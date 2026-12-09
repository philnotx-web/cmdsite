// stole.cc Helper: a little menu bar app that lets stole.cc/player see what this Mac is playing.
//
// It does these things and nothing else:
//   1. It listens to the Mac's sound (Core Audio's process tap on macOS 14.2 and later, which only
//      needs the "system audio recording" permission; ScreenCaptureKit on older systems) and sends
//      it, mixed to mono, to the page. The page analyses it itself, the same way it analyses a song
//      it plays, so the visualizers sit exactly on the beat. Nothing is recorded or kept.
//   2. It asks Apple Music what is playing: title, artist, album, where in the song, the cover.
//   3. It passes on the page's buttons to Apple Music: next, previous, play/pause.
//   4. When turned on in its menu, it serves a remote for the phone on the home network (at a secret
//      address, shown as a QR code): the same buttons, the volume, and what the player page shows
//      (visualizer, lyrics, colours), passed on to the page. The phone never gets the sound.
//   5. When turned on in its menu (with a Lanyard key), it tells stole.cc what plays, for the live
//      strip on the homepage, and what was played (with when), for its "Recently played".
//
// The page talks to it over a WebSocket on 127.0.0.1:47321. Only pages from stole.cc (and from
// this Mac) may connect: a browser always says where a page comes from. On the same port it also
// hands out stole.cc's own files (http://127.0.0.1:47321/player/), fetched from the site: Safari
// won't let a page from https://stole.cc open ws://127.0.0.1, but this copy from the Mac may.
//
// What goes over the socket (all JSON text, except the sound):
//   to the page    {"type":"hello", "version", "sampleRate", "audio", "music"}
//                  {"type":"audio", "state": "on"|"silent"|"off"|"denied", "source", "sampleRate", "message"}
//                  {"type":"track", "state": "playing"|"paused"|"stopped"|"off"|"denied", "title", "artist",
//                   "album", "duration", "position", "id"}
//                  {"type":"art", "id", "data": "data:image/jpeg;base64,…"}   (or "data": null)
//                  binary: the sound, 32-bit float, mono, at sampleRate, in pieces of about 10 ms
//                  {"type":"remote", "enabled", "url", "qr", "phones"}      (the phone remote)
//                  {"type":"control", "cmd": "style"|"lyrics"|"info"|"colours"|"drops", "value"}  (from the phone)
//   from the page  {"cmd": "next"|"previous"|"playpause"}, {"cmd":"volume","value":0…100}, {"cmd":"seek","value":seconds},
//                  {"cmd":"state", "style", "lyrics", "info", "colours", "drops"}  (for the phone),
//                  {"cmd":"remote","value":true|false}  (turns the phone remote on or off)
//                  {"cmd":"quotes","value":true|false}  (prices for the side panel, once a minute while on)
//   and back       {"type":"quotes", "at", "items": [{"id", "name", "price", "currency", "change", "spark"}]}
//
// Build: helper/build.sh (needs Xcode or its command line tools), or take the app the GitHub
// workflow builds.

import AppKit
import AudioToolbox
import CoreAudio
import CoreImage
import CoreMedia
import CryptoKit
import Network
import ScreenCaptureKit
import Security
import ServiceManagement

let PORT: UInt16 = 47321          // for this Mac's browser (127.0.0.1 only)
let REMOTE_PORT: UInt16 = 47322   // for the phone, on the home network, when turned on
let PLAYER_URL = URL(string: "https://stole.cc/player/")!
// the same page, from this Mac: Safari won't let https://stole.cc talk to ws://127.0.0.1 (mixed
// content) and Chrome asks first, but a page from this Mac may in every browser (see SiteMirror)
let LOCAL_PLAYER_URL = URL(string: "http://127.0.0.1:47321/player/")!
let SITE = URL(string: "https://www.stole.cc")!
let ALLOWED_HOSTS: Set<String> = ["stole.cc", "www.stole.cc", "localhost", "127.0.0.1"]
let MUSIC_BUNDLE = "com.apple.Music"
let DISCORD_ID = "832332232982528000"   // whose Lanyard values the helper writes (changeable in its menu)

enum HelperError: Error, CustomStringConvertible {
    case os(String, OSStatus)
    case message(String)
    var description: String {
        switch self {
        case let .os(what, status): return "\(what) (\(status))"
        case let .message(m): return m
        }
    }
}

// MARK: - the sound, waiting to be sent

/// Samples from the capture (a real-time thread) to the sender (the server's queue), mixed to mono.
final class SoundQueue {
    private let lock = NSLock()
    private var samples: [Float] = []
    private(set) var level: Float = 0  // how loud the last piece was (RMS)

    func push(_ list: UnsafeMutableAudioBufferListPointer) {
        guard list.count > 0 else { return }
        var mono: [Float]
        if list.count == 1 {
            // interleaved: every frame holds all channels
            let b = list[0]
            guard let data = b.mData else { return }
            let ch = max(1, Int(b.mNumberChannels))
            let frames = Int(b.mDataByteSize) / MemoryLayout<Float>.size / ch
            let p = data.assumingMemoryBound(to: Float.self)
            mono = [Float](repeating: 0, count: frames)
            for i in 0..<frames {
                var s: Float = 0
                for c in 0..<ch { s += p[i * ch + c] }
                mono[i] = s / Float(ch)
            }
        } else {
            // one buffer per channel
            var frames = Int.max
            for b in list { frames = min(frames, Int(b.mDataByteSize) / MemoryLayout<Float>.size) }
            guard frames > 0, frames != Int.max else { return }
            mono = [Float](repeating: 0, count: frames)
            for b in list {
                guard let data = b.mData else { continue }
                let p = data.assumingMemoryBound(to: Float.self)
                for i in 0..<frames { mono[i] += p[i] }
            }
            let k = 1 / Float(list.count)
            for i in 0..<frames { mono[i] *= k }
        }
        var sum: Float = 0
        for s in mono { sum += s * s }
        lock.lock()
        samples.append(contentsOf: mono)
        if samples.count > 96000 { samples.removeFirst(samples.count - 96000) }  // nobody's taking them
        level = mono.isEmpty ? 0 : (sum / Float(mono.count)).squareRoot()
        lock.unlock()
    }

    func take() -> [Float] {
        lock.lock()
        defer { lock.unlock() }
        let out = samples
        samples.removeAll(keepingCapacity: true)
        return out
    }
}

// MARK: - listening: Core Audio process tap (macOS 14.2+)

@available(macOS 14.2, *)
final class TapSource {
    private let sound: SoundQueue
    private var tapID = AudioObjectID(kAudioObjectUnknown)
    private var aggregateID = AudioObjectID(kAudioObjectUnknown)
    private var procID: AudioDeviceIOProcID?
    private(set) var sampleRate: Double = 48000

    init(sound: SoundQueue) { self.sound = sound }

    func start(onlyPID: pid_t?) throws {
        let desc: CATapDescription
        if let pid = onlyPID, let process = audioProcess(of: pid) {
            desc = CATapDescription(stereoMixdownOfProcesses: [process])
        } else {
            desc = CATapDescription(stereoGlobalTapButExcludeProcesses: [])
        }
        desc.uuid = UUID()
        desc.name = "stole.cc Helper"
        desc.isPrivate = true
        desc.muteBehavior = .unmuted

        var tap = AudioObjectID(kAudioObjectUnknown)
        var err = AudioHardwareCreateProcessTap(desc, &tap)
        guard err == noErr else { throw HelperError.os("Could not create the audio tap", err) }
        tapID = tap

        var format = AudioStreamBasicDescription()
        var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        var address = AudioObjectPropertyAddress(mSelector: kAudioTapPropertyFormat, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        if AudioObjectGetPropertyData(tap, &address, 0, nil, &size, &format) == noErr, format.mSampleRate > 0 {
            sampleRate = format.mSampleRate
        }

        // the tap runs inside a private aggregate device, clocked by the current output
        let output = try defaultOutputUID()
        let description: [String: Any] = [
            kAudioAggregateDeviceNameKey: "stole.cc Helper",
            kAudioAggregateDeviceUIDKey: UUID().uuidString,
            kAudioAggregateDeviceMainSubDeviceKey: output,
            kAudioAggregateDeviceIsPrivateKey: true,
            kAudioAggregateDeviceIsStackedKey: false,
            kAudioAggregateDeviceTapAutoStartKey: true,
            kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: output]],
            kAudioAggregateDeviceTapListKey: [[kAudioSubTapDriftCompensationKey: true, kAudioSubTapUIDKey: desc.uuid.uuidString]],
        ]
        var aggregate = AudioObjectID(kAudioObjectUnknown)
        err = AudioHardwareCreateAggregateDevice(description as CFDictionary, &aggregate)
        guard err == noErr else { stop(); throw HelperError.os("Could not create the aggregate device", err) }
        aggregateID = aggregate

        let sound = self.sound
        err = AudioDeviceCreateIOProcIDWithBlock(&procID, aggregate, nil) { _, input, _, _, _ in
            sound.push(UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input)))
        }
        guard err == noErr else { stop(); throw HelperError.os("Could not listen to the device", err) }
        err = AudioDeviceStart(aggregate, procID)
        guard err == noErr else { stop(); throw HelperError.os("Could not start listening", err) }
    }

    func stop() {
        if aggregateID != kAudioObjectUnknown {
            if let procID {
                AudioDeviceStop(aggregateID, procID)
                AudioDeviceDestroyIOProcID(aggregateID, procID)
            }
            AudioHardwareDestroyAggregateDevice(aggregateID)
        }
        if tapID != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tapID) }
        procID = nil
        aggregateID = AudioObjectID(kAudioObjectUnknown)
        tapID = AudioObjectID(kAudioObjectUnknown)
    }

    private func audioProcess(of pid: pid_t) -> AudioObjectID? {
        var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyTranslatePIDToProcessObject, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var qualifier = pid
        var object = AudioObjectID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        let err = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, UInt32(MemoryLayout<pid_t>.size), &qualifier, &size, &object)
        return err == noErr && object != kAudioObjectUnknown ? object : nil
    }
}

func defaultOutputUID() throws -> String {
    var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var device = AudioObjectID(kAudioObjectUnknown)
    var size = UInt32(MemoryLayout<AudioObjectID>.size)
    var err = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &device)
    guard err == noErr, device != kAudioObjectUnknown else { throw HelperError.os("No output device", err) }
    address.mSelector = kAudioDevicePropertyDeviceUID
    var uid: Unmanaged<CFString>?
    size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    err = withUnsafeMutablePointer(to: &uid) { AudioObjectGetPropertyData(device, &address, 0, nil, &size, $0) }
    guard err == noErr, let value = uid?.takeRetainedValue() else { throw HelperError.os("The output device has no ID", err) }
    return value as String
}

// MARK: - listening: ScreenCaptureKit (macOS 13 to 14.1)

final class StreamSource: NSObject, SCStreamOutput, SCStreamDelegate {
    private let sound: SoundQueue
    private var stream: SCStream?
    private let queue = DispatchQueue(label: "cc.stole.helper.stream")
    let sampleRate: Double = 48000
    var onStop: ((Error) -> Void)?

    init(sound: SoundQueue) { self.sound = sound }

    func start(onlyBundle: String?, done: @escaping (Error?) -> Void) {
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { content, error in
            guard let content, let display = content.displays.first else {
                done(error ?? HelperError.message("No display to capture from"))
                return
            }
            let filter: SCContentFilter
            if let bundle = onlyBundle, let app = content.applications.first(where: { $0.bundleIdentifier == bundle }) {
                filter = SCContentFilter(display: display, including: [app], exceptingWindows: [])
            } else {
                let me = content.applications.filter { $0.processID == ProcessInfo.processInfo.processIdentifier }
                filter = SCContentFilter(display: display, excludingApplications: me, exceptingWindows: [])
            }
            let config = SCStreamConfiguration()
            config.capturesAudio = true
            config.excludesCurrentProcessAudio = true
            config.sampleRate = Int(self.sampleRate)
            config.channelCount = 2
            config.width = 2
            config.height = 2
            config.minimumFrameInterval = CMTime(value: 1, timescale: 1)
            config.showsCursor = false
            let stream = SCStream(filter: filter, configuration: config, delegate: self)
            do {
                try stream.addStreamOutput(self, type: .audio, sampleHandlerQueue: self.queue)
                try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: self.queue)
            } catch {
                done(error)
                return
            }
            self.stream = stream
            stream.startCapture { error in done(error) }
        }
    }

    func stop() {
        stream?.stopCapture { _ in }
        stream = nil
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, sampleBuffer.isValid else { return }
        try? sampleBuffer.withAudioBufferList { list, _ in sound.push(list) }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        onStop?(error)
    }
}

// MARK: - Apple Music

struct Track: Equatable {
    var state = "off"
    var title = "", artist = "", album = ""
    var duration: Double = 0, position: Double = 0
    var id = ""
    var volume = -1
    var error = ""   // what Music wouldn't say, and why (shown in the menu and on the page)

    var json: [String: Any] {
        var j: [String: Any] = ["type": "track", "state": state, "title": title, "artist": artist, "album": album, "duration": duration, "position": position, "id": id]
        if volume >= 0 { j["volume"] = volume }
        if !error.isEmpty { j["error"] = error }
        return j
    }
}

final class Music {
    private let US = "\u{1F}"  // between the fields of the answer
    // Every piece is asked for on its own: one that Music won't give (a song streamed and not in the
    // library, a radio station) doesn't take the others with it, and what went wrong is passed on.
    private lazy var nowScript = compile("""
    if application "Music" is not running then return "off"
    set sep to character id 31
    set st to ""
    set v to -1
    set nm to ""
    set ar to ""
    set al to ""
    set d to 0
    set pp to 0
    set pid to ""
    set err to ""
    tell application "Music"
        try
            set st to (player state as text)
        on error e number n
            set err to err & "state " & n & ": " & e & ". "
        end try
        try
            set v to sound volume
        end try
        if st is not "stopped" then
            try
                set t to current track
                try
                    set nm to name of t
                end try
                try
                    set ar to artist of t
                end try
                try
                    set al to album of t
                end try
                try
                    set d to duration of t
                end try
                try
                    set pid to persistent ID of t
                end try
            on error e number n
                set err to err & "track " & n & ": " & e & ". "
            end try
            if nm is "" then
                try
                    set nm to current stream title
                end try
            end if
            try
                set pp to player position
            end try
        end if
    end tell
    return st & sep & nm & sep & ar & sep & al & sep & (d as text) & sep & (pp as text) & sep & pid & sep & (v as text) & sep & err
    """)
    private lazy var artScript = compile("""
    tell application "Music"
        return raw data of artwork 1 of current track
    end tell
    """)

    private func compile(_ source: String) -> NSAppleScript? {
        let script = NSAppleScript(source: source)
        var error: NSDictionary?
        script?.compileAndReturnError(&error)
        return script
    }

    /// What's playing now. Call on the main thread.
    func now() -> Track {
        var t = Track()
        guard let script = nowScript else { t.error = "AppleScript didn't compile"; return t }
        var error: NSDictionary?
        let result = script.executeAndReturnError(&error)
        if let error {
            let code = error[NSAppleScript.errorNumber] as? Int ?? 0
            // -1743: not allowed to control Music; -600: it quit while asked
            t.state = code == -1743 ? "denied" : "off"
            t.error = "\(code): \(error[NSAppleScript.errorMessage] as? String ?? "")"
            return t
        }
        let text = result.stringValue ?? "off"
        if text == "off" { return t }
        let parts = text.components(separatedBy: US)
        let number = { (i: Int) -> Double in parts.count > i ? Double(parts[i].replacingOccurrences(of: ",", with: ".")) ?? 0 : 0 }
        t.state = Music.state(parts[0])
        if parts.count > 8 { t.error = parts[8].trimmingCharacters(in: .whitespaces) }
        if t.error.contains("-1743") { t.state = "denied" }
        if parts.count >= 7, t.state != "stopped" {
            t.title = parts[1]
            t.artist = parts[2]
            t.album = parts[3]
            t.duration = number(4)
            t.position = number(5)
            t.id = parts[6].isEmpty ? (t.title.isEmpty ? "" : "\(t.title)|\(t.artist)") : parts[6]
        }
        if parts.count >= 8, let v = Int(parts[7]), v >= 0 { t.volume = v }
        return t
    }

    /// "playing", or the raw constant AppleScript sometimes hands back instead («constant ****kPSP»)
    static func state(_ raw: String) -> String {
        let s = raw.trimmingCharacters(in: .whitespaces)
        if s.contains("kPSP") { return "playing" }
        if s.contains("kPSp") { return "paused" }
        if s.contains("kPSS") { return "stopped" }
        if s.contains("kPSF") || s.contains("kPSR") { return "playing" }
        switch s.lowercased() {
        case "playing", "fast forwarding", "rewinding": return "playing"
        case "paused": return "paused"
        case "stopped": return "stopped"
        case "": return "unknown"
        default: return s.lowercased()
        }
    }

    // ---- what Music tells everyone: every new song, every play and pause ----
    // Music posts "com.apple.Music.playerInfo" to the whole Mac when that happens, with the song's
    // name, artist, album, length and the state. It needs no permission and works for every song,
    // in the library or not; only where in the song it is, it doesn't say (that's counted from then).

    private(set) var told: (track: Track, at: Date)?

    func listen(_ changed: @escaping () -> Void) {
        DistributedNotificationCenter.default().addObserver(forName: Notification.Name("com.apple.Music.playerInfo"), object: nil, queue: .main) { [weak self] note in
            guard let self, let info = note.userInfo else { return }
            var t = Track()
            t.state = Music.state((info["Player State"] as? String) ?? "")
            t.title = (info["Name"] as? String) ?? ""
            t.artist = (info["Artist"] as? String) ?? ""
            t.album = (info["Album"] as? String) ?? ""
            if let ms = info["Total Time"] as? NSNumber { t.duration = ms.doubleValue / 1000 }
            if let pid = info["PersistentID"] as? NSNumber { t.id = String(format: "%016llX", pid.uint64Value) }
            if t.id.isEmpty, !t.title.isEmpty { t.id = "\(t.title)|\(t.artist)" }
            // where in the song: from the start for a new one, carried on for the same one
            if let last = self.told, last.track.id == t.id, !t.id.isEmpty {
                t.position = last.track.position + (last.track.state == "playing" ? Date().timeIntervalSince(last.at) : 0)
            }
            self.told = (t, Date())
            changed()
        }
    }

    /// What Music last told, carried on to now.
    func toldNow() -> Track? {
        guard var t = told?.track, let at = told?.at, !t.title.isEmpty else { return nil }
        if t.state == "playing" {
            t.position += Date().timeIntervalSince(at)
            if t.duration > 0, t.position > t.duration + 5 { return nil }  // long over, and nothing since
        }
        return t
    }

    /// The cover of the current track, small, as a data URL. Call on the main thread.
    func artwork() -> String? {
        guard let script = artScript else { return nil }
        var error: NSDictionary?
        let result = script.executeAndReturnError(&error)
        guard error == nil else { return nil }
        let data = result.data
        guard !data.isEmpty, let image = NSImage(data: data) else { return nil }
        let side: CGFloat = 640
        let scale = min(1, side / max(image.size.width, image.size.height, 1))
        let size = NSSize(width: max(1, (image.size.width * scale).rounded()), height: max(1, (image.size.height * scale).rounded()))
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width), pixelsHigh: Int(size.height), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        NSGraphicsContext.current?.imageInterpolation = .high
        image.draw(in: NSRect(origin: .zero, size: size), from: .zero, operation: .copy, fraction: 1)
        NSGraphicsContext.restoreGraphicsState()
        guard let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.86]) else { return nil }
        return "data:image/jpeg;base64," + jpeg.base64EncodedString()
    }

    /// next, previous, playpause, volume (with a value from 0 to 100), or seek (to a place in seconds).
    func command(_ cmd: String, value: Any? = nil) {
        let verb: String
        switch cmd {
        case "next": verb = "next track"
        case "previous": verb = "back track"
        case "playpause": verb = "playpause"
        case "volume":
            let n = (value as? NSNumber)?.intValue ?? Int("\(value ?? "")") ?? -1
            guard (0...100).contains(n) else { return }
            verb = "set sound volume to \(n)"
        case "seek":
            // somewhere in the song, in seconds (written with a point, whatever the Mac's language)
            let at = (value as? NSNumber)?.doubleValue ?? Double("\(value ?? "")") ?? -1
            guard at.isFinite, at >= 0, at < 24 * 3600 else { return }
            verb = "set player position to \(String(format: "%.1f", at))"
        default: return
        }
        let script = NSAppleScript(source: "if application \"Music\" is running then tell application \"Music\" to \(verb)")
        var error: NSDictionary?
        script?.executeAndReturnError(&error)
    }
}

// MARK: - the servers: one for this Mac's browser, one for the phone

enum ServerKind { case local, remote }

final class Client {
    let connection: NWConnection
    private var buffer: [UInt8] = []
    private(set) var open = false
    private weak var server: Server?

    init(_ connection: NWConnection, server: Server) {
        self.connection = connection
        self.server = server
    }

    func start(on queue: DispatchQueue) {
        connection.stateUpdateHandler = { [weak self] state in
            switch state {
            case .failed, .cancelled: self.map { $0.server?.drop($0) }
            default: break
            }
        }
        connection.start(queue: queue)
        receive()
    }

    private func receive() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 1 << 16) { [weak self] data, _, complete, error in
            guard let self else { return }
            if let data, !data.isEmpty {
                self.buffer.append(contentsOf: data)
                self.process()
            }
            if complete || error != nil { self.close(); return }
            self.receive()
        }
    }

    private func process() {
        if !open {
            guard let end = find([13, 10, 13, 10]) else {
                if buffer.count > 16384 { close() }
                return
            }
            let head = String(decoding: buffer[0..<end], as: UTF8.self)
            buffer.removeFirst(end + 4)
            handshake(head)
        }
        while open, let (op, payload) = frame() {
            switch op {
            case 0x1: server?.received(String(decoding: payload, as: UTF8.self), from: self)
            case 0x8: send(0x8, Data()); close(); return
            case 0x9: send(0xA, Data(payload))
            default: break
            }
        }
    }

    private func find(_ needle: [UInt8]) -> Int? {
        guard buffer.count >= needle.count else { return nil }
        for i in 0...(buffer.count - needle.count) where buffer[i] == needle[0] {
            if Array(buffer[i..<(i + needle.count)]) == needle { return i }
        }
        return nil
    }

    private func handshake(_ head: String) {
        guard let server else { close(); return }
        var headers: [String: String] = [:]
        let lines = head.components(separatedBy: "\r\n")
        let request = (lines.first ?? "").split(separator: " ")
        let path = request.count > 1 ? String(request[1]).components(separatedBy: "?")[0] : "/"
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            headers[line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        let upgrade = headers["upgrade"]?.lowercased() == "websocket"

        switch server.kind {
        case .local:
            if !upgrade {
                // stole.cc's own files, passed on from the site: only to a browser on this Mac that asked
                // for this address (not to a page that merely points a name of its own at 127.0.0.1)
                let hostHeader = (headers["host"] ?? "").lowercased()
                guard hostHeader == "127.0.0.1:\(server.port)" || hostHeader == "localhost:\(server.port)" else {
                    respond("403 Forbidden", "text/plain", Data("Only this Mac.\n".utf8)); return
                }
                guard request.first == "GET" else { respond("405 Method Not Allowed", "text/plain", Data()); return }
                if path == "/" || path == "/player" { redirect("/player/"); return }
                server.mirror.get(path) { [weak self] status, type, body in
                    guard let self, let queue = self.server?.queue else { return }
                    queue.async { self.respond("\(status) \(status == 200 ? "OK" : "Status")", type, body) }
                }
                return
            }
            // the socket: only pages from stole.cc (or from this Mac)
            let origin = headers["origin"] ?? ""
            let host = URLComponents(string: origin)?.host?.lowercased() ?? ""
            guard ALLOWED_HOSTS.contains(host) else { respond("403 Forbidden", "text/plain", Data("Only stole.cc may connect.\n".utf8)); return }
        case .remote:
            // the phone: only at the secret address; the page there, and its socket
            let base = "/r/\(server.token)"
            if !upgrade, path == base || path == base + "/" {
                respond("200 OK", "text/html; charset=utf-8", server.page)
                return
            }
            guard upgrade, path == base + "/ws" else { respond("404 Not Found", "text/plain", Data("Not here.\n".utf8)); return }
        }
        guard let key = headers["sec-websocket-key"] else { respond("400 Bad Request", "text/plain", Data()); return }
        let digest = Insecure.SHA1.hash(data: Data((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").utf8))
        let accept = Data(digest).base64EncodedString()
        let reply = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: \(accept)\r\n\r\n"
        connection.send(content: Data(reply.utf8), completion: .contentProcessed { _ in })
        open = true
        server.opened(self)
    }

    private func redirect(_ to: String) {
        let reply = Data("HTTP/1.1 302 Found\r\nLocation: \(to)\r\nContent-Length: 0\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n".utf8)
        connection.send(content: reply, completion: .contentProcessed { [weak self] _ in self?.close() })
    }

    private func respond(_ status: String, _ type: String, _ body: Data) {
        var reply = Data("HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n".utf8)
        reply.append(body)
        connection.send(content: reply, completion: .contentProcessed { [weak self] _ in self?.close() })
    }

    /// One whole frame from the buffer, unmasked, if it's all there.
    private func frame() -> (UInt8, [UInt8])? {
        guard buffer.count >= 2 else { return nil }
        let op = buffer[0] & 0x0F
        let masked = buffer[1] & 0x80 != 0
        var length = Int(buffer[1] & 0x7F)
        var at = 2
        if length == 126 {
            guard buffer.count >= 4 else { return nil }
            length = Int(buffer[2]) << 8 | Int(buffer[3])
            at = 4
        } else if length == 127 {
            guard buffer.count >= 10 else { return nil }
            length = 0
            for i in 0..<8 { length = length << 8 | Int(buffer[2 + i]) }
            at = 10
        }
        var mask: [UInt8] = [0, 0, 0, 0]
        if masked {
            guard buffer.count >= at + 4 else { return nil }
            mask = Array(buffer[at..<(at + 4)])
            at += 4
        }
        guard length < (1 << 24), buffer.count >= at + length else { return nil }
        var payload = Array(buffer[at..<(at + length)])
        if masked { for i in 0..<payload.count { payload[i] ^= mask[i & 3] } }
        buffer.removeFirst(at + length)
        return (op, payload)
    }

    func send(_ op: UInt8, _ payload: Data) {
        var head: [UInt8] = [0x80 | op]
        let n = payload.count
        if n < 126 {
            head.append(UInt8(n))
        } else if n < 65536 {
            head += [126, UInt8(n >> 8), UInt8(n & 0xFF)]
        } else {
            head.append(127)
            for i in (0..<8).reversed() { head.append(UInt8((n >> (i * 8)) & 0xFF)) }
        }
        var data = Data(head)
        data.append(payload)
        connection.send(content: data, completion: .contentProcessed { _ in })
    }

    func sendJSON(_ object: [String: Any]) {
        guard open, let data = try? JSONSerialization.data(withJSONObject: object) else { return }
        send(0x1, data)
    }

    func close() {
        open = false
        connection.cancel()
    }
}

/// stole.cc's own files, fetched from the site as a page on this Mac asks for them, and kept: when the
/// site can't be reached, what was fetched last is handed out.
final class SiteMirror {
    private var kept: [String: (type: String, body: Data)] = [:]
    private let lock = NSLock()
    private let session: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 10
        return URLSession(configuration: config)
    }()

    func get(_ path: String, done: @escaping (Int, String, Data) -> Void) {
        guard path.hasPrefix("/"), !path.contains(".."), !path.contains("//"),
              let url = URL(string: path, relativeTo: SITE)?.absoluteURL else {
            done(404, "text/plain", Data("Not here.\n".utf8)); return
        }
        session.dataTask(with: url) { [weak self] data, response, _ in
            guard let self else { return }
            if let http = response as? HTTPURLResponse, let data {
                let type = http.value(forHTTPHeaderField: "Content-Type") ?? "application/octet-stream"
                if http.statusCode == 200 { self.lock.lock(); self.kept[path] = (type, data); self.lock.unlock() }
                done(http.statusCode, type, data)
                return
            }
            self.lock.lock(); let copy = self.kept[path]; self.lock.unlock()
            if let copy { done(200, copy.type, copy.body) }
            else { done(502, "text/plain; charset=utf-8", Data("stole.cc can't be reached right now.\n".utf8)) }
        }.resume()
    }
}

final class Server {
    let kind: ServerKind
    let port: UInt16
    let queue: DispatchQueue
    var token = ""          // remote: the secret part of the address
    var page = Data()       // remote: the page it serves
    let mirror = SiteMirror()  // local: stole.cc's files, passed on
    private var listener: NWListener?
    private var clients: [ObjectIdentifier: Client] = [:]
    private var wanted = false
    var onOpen: ((Client) -> Void)?
    var onMessage: (([String: Any]) -> Void)?
    var onCount: ((Int) -> Void)?
    private(set) var error: String?

    init(kind: ServerKind, port: UInt16) {
        self.kind = kind
        self.port = port
        self.queue = DispatchQueue(label: "cc.stole.helper.server.\(port)")
    }

    func start() {
        wanted = true
        guard listener == nil else { return }
        do {
            let params = NWParameters.tcp
            if kind == .local { params.requiredInterfaceType = .loopback }  // this Mac only
            params.allowLocalEndpointReuse = true
            let listener = try NWListener(using: params, on: NWEndpoint.Port(rawValue: port)!)
            listener.newConnectionHandler = { [weak self] connection in
                guard let self else { return }
                let client = Client(connection, server: self)
                self.clients[ObjectIdentifier(client)] = client
                client.start(on: self.queue)
            }
            listener.stateUpdateHandler = { [weak self] state in
                guard let self else { return }
                switch state {
                case .ready: self.error = nil
                case let .failed(err):
                    self.error = "Port \(self.port): \(err)"
                    self.listener?.cancel()
                    self.listener = nil
                    // try again in a moment (another copy may still be quitting)
                    self.queue.asyncAfter(deadline: .now() + 3) { if self.wanted { self.start() } }
                default: break
                }
            }
            listener.start(queue: queue)
            self.listener = listener
        } catch {
            self.error = "\(error)"
        }
    }

    func stop() {
        wanted = false
        queue.async {
            self.listener?.cancel()
            self.listener = nil
            for c in self.clients.values { c.close() }
            self.clients.removeAll()
            self.report()
        }
    }

    func opened(_ client: Client) {
        onOpen?(client)
        report()
    }

    func drop(_ client: Client) {
        queue.async {
            self.clients[ObjectIdentifier(client)] = nil
            self.report()
        }
    }

    private func report() {
        let n = clients.values.filter(\.open).count
        DispatchQueue.main.async { self.onCount?(n) }
    }

    func received(_ text: String, from client: Client) {
        guard let data = text.data(using: .utf8), let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        DispatchQueue.main.async { self.onMessage?(object) }
    }

    /// To every open client. Call on the server's queue.
    func broadcast(_ op: UInt8, _ payload: Data) {
        for client in clients.values where client.open { client.send(op, payload) }
    }

    func broadcastJSON(_ object: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
        queue.async { self.broadcast(0x1, data) }
    }

    var hasClients: Bool { clients.values.contains { $0.open } }
}

// MARK: - the home network: this Mac's address, and a QR code for the phone

func lanAddress() -> String? {
    var list: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&list) == 0, let first = list else { return nil }
    defer { freeifaddrs(list) }
    var fallback: String?
    for item in sequence(first: first, next: { $0.pointee.ifa_next }) {
        let ifa = item.pointee
        guard let addr = ifa.ifa_addr, addr.pointee.sa_family == UInt8(AF_INET) else { continue }
        guard (ifa.ifa_flags & UInt32(IFF_UP)) != 0, (ifa.ifa_flags & UInt32(IFF_LOOPBACK)) == 0 else { continue }
        let name = String(cString: ifa.ifa_name)
        var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        guard getnameinfo(addr, socklen_t(addr.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
        let ip = String(cString: host)
        if name == "en0" { return ip }
        if fallback == nil, name.hasPrefix("en") { fallback = ip }
    }
    return fallback
}

func qrCode(_ text: String, scale: CGFloat = 8) -> (image: NSImage, dataURL: String)? {
    guard let filter = CIFilter(name: "CIQRCodeGenerator") else { return nil }
    filter.setValue(Data(text.utf8), forKey: "inputMessage")
    filter.setValue("M", forKey: "inputCorrectionLevel")
    guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: scale, y: scale)) else { return nil }
    let context = CIContext()
    guard let cg = context.createCGImage(output, from: output.extent) else { return nil }
    let rep = NSBitmapImageRep(cgImage: cg)
    guard let png = rep.representation(using: .png, properties: [:]) else { return nil }
    return (NSImage(cgImage: cg, size: NSSize(width: cg.width, height: cg.height)), "data:image/png;base64," + png.base64EncodedString())
}

// MARK: - publishing through Lanyard: the homepage's live strip
//
// Lanyard (api.lanyard.rest) already shows the Discord status on stole.cc. It also keeps a few
// values per account ("KV") that anyone can read with that status. With a Lanyard key (the Lanyard
// bot sends one for ".apikey"), the helper puts one there:
//   music  what plays right now: {"v":1,"state","title","artist","album","duration","position","at"}
//   recent, hist, hist0…  what was played (see History below)

enum Keychain {
    static let service = "cc.stole.helper"
    static func get(_ account: String) -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    static func set(_ account: String, _ value: String?) {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
        SecItemDelete(base as CFDictionary)
        guard let value, !value.isEmpty else { return }
        var add = base
        add[kSecValueData as String] = Data(value.utf8)
        SecItemAdd(add as CFDictionary, nil)
    }
}

final class Lanyard {
    var userID: String {
        get { UserDefaults.standard.string(forKey: "discordID") ?? DISCORD_ID }
        set { UserDefaults.standard.set(newValue, forKey: "discordID") }
    }
    var key: String? {
        get { Keychain.get("lanyard") }
        set { Keychain.set("lanyard", newValue) }
    }
    private(set) var lastError: String?
    private(set) var lastOK: Date?

    /// Puts one value; done says whether it worked (on the main thread).
    func put(_ name: String, _ value: String, wait: Bool = false, done: ((Bool) -> Void)? = nil) {
        guard let key, !key.isEmpty, let url = URL(string: "https://api.lanyard.rest/v1/users/\(userID)/kv/\(name)") else { done?(false); return }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "PUT"
        request.setValue(key, forHTTPHeaderField: "Authorization")
        request.setValue("text/plain; charset=utf-8", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(value.utf8)
        let finished = DispatchSemaphore(value: 0)
        URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            let ok = (200..<300).contains(status)
            DispatchQueue.main.async {
                if ok { self?.lastOK = Date(); self?.lastError = nil } else {
                    let body = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                    self?.lastError = error?.localizedDescription ?? "HTTP \(status) \(body.prefix(120))"
                }
                done?(ok)
            }
            finished.signal()
        }.resume()
        if wait { _ = finished.wait(timeout: .now() + 2) }
    }

    /// Takes one value away.
    func delete(_ name: String) {
        guard let key, !key.isEmpty, let url = URL(string: "https://api.lanyard.rest/v1/users/\(userID)/kv/\(name)") else { return }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "DELETE"
        request.setValue(key, forHTTPHeaderField: "Authorization")
        URLSession.shared.dataTask(with: request).resume()
    }
}

// MARK: - what was played: the homepage's "Recently played"
//
// Last.fm wants Pro now even for the recent tracks, so the history comes from this Mac: Apple
// Music's own "played date" of every song in the library (read at the start and every half hour,
// so plays on the iPhone count too, once iCloud has brought them over), plus every song the helper
// hears playing for 30 seconds (or half of it, if shorter), songs not in the library included.
// It's kept in ~/Library/Application Support/stole.cc Helper/history.json and, with a Lanyard key,
// published next to "music":
//   recent   the newest 30 plays: {"v":1,"p":[[title, artist, album, unix seconds], …]}
//   hist     the search index, how it's split: {"v":1,"n":<pieces>,"z":"deflate-raw","at":<unix s>,"count":<songs>}
//   hist0…   the index itself: {"v":1,"a":[artists],"l":[albums],"s":[[title, artist#, album#, last played, plays], …]}
//            newest first, the newest 1,200 songs, deflated and in base64, cut into pieces of 28,000

final class History {
    struct Song: Codable { var title: String; var artist: String; var album: String; var last: Double; var plays: Int }
    struct Play: Codable { var title: String; var artist: String; var album: String; var at: Double }
    private struct Saved: Codable { var songs: [Song]; var plays: [Play] }

    private(set) var songs: [String: Song] = [:]
    private(set) var plays: [Play] = []          // newest first
    private(set) var libraryError: String?
    private let file: URL
    private lazy var libraryScript: NSAppleScript? = {
        let script = NSAppleScript(source: """
        if application "Music" is running then
            tell application "Music"
                set r to a reference to (every track of library playlist 1 whose played count > 0)
                return {name of r, artist of r, album of r, played date of r, played count of r}
            end tell
        else
            return "off"
        end if
        """)
        var error: NSDictionary?
        script?.compileAndReturnError(&error)
        return script
    }()

    init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? URL(fileURLWithPath: NSHomeDirectory())
        let dir = base.appendingPathComponent("stole.cc Helper", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        file = dir.appendingPathComponent("history.json")
        if let data = try? Data(contentsOf: file), let saved = try? JSONDecoder().decode(Saved.self, from: data) {
            for s in saved.songs { songs[History.key(s.title, s.artist, s.album)] = s }
            plays = saved.plays
        }
    }

    static func key(_ title: String, _ artist: String, _ album: String) -> String {
        [title, artist, album].map { $0.lowercased() }.joined(separator: "\u{1F}")
    }

    var count: Int { songs.count }

    /// Newest first.
    var sorted: [Song] { songs.values.sorted { $0.last > $1.last } }

    private func save() {
        let keep = Array(sorted.prefix(5000))
        guard let data = try? JSONEncoder().encode(Saved(songs: keep, plays: plays)) else { return }
        try? data.write(to: file, options: .atomic)
    }

    /// A song heard just now.
    func played(_ t: Track, at date: Date = Date()) {
        let at = date.timeIntervalSince1970
        let k = History.key(t.title, t.artist, t.album)
        var song = songs[k] ?? Song(title: t.title, artist: t.artist, album: t.album, last: 0, plays: 0)
        song.last = max(song.last, at)
        song.plays += 1
        songs[k] = song
        plays.insert(Play(title: t.title, artist: t.artist, album: t.album, at: at), at: 0)
        if plays.count > 60 { plays.removeLast(plays.count - 60) }
        save()
    }

    /// Apple Music's memory of the library. Call on the main thread; says whether anything changed.
    @discardableResult
    func readLibrary() -> Bool {
        guard let script = libraryScript else { return false }
        var error: NSDictionary?
        let result = script.executeAndReturnError(&error)
        if let error {
            libraryError = (error[NSAppleScript.errorMessage] as? String) ?? "AppleScript \(error[NSAppleScript.errorNumber] ?? "")"
            return false
        }
        libraryError = nil
        guard result.numberOfItems == 5, let names = result.atIndex(1), let artists = result.atIndex(2),
              let albums = result.atIndex(3), let dates = result.atIndex(4), let counts = result.atIndex(5) else { return false }
        let n = names.numberOfItems
        guard n > 0 else { return false }
        let newestPlay = plays.first?.at ?? 0
        var changed = false
        var caught: [Play] = []
        for i in 1...n {
            guard let title = names.atIndex(i)?.stringValue, !title.isEmpty, let date = dates.atIndex(i)?.dateValue else { continue }
            let artist = artists.atIndex(i)?.stringValue ?? ""
            let album = albums.atIndex(i)?.stringValue ?? ""
            let count = Int(counts.atIndex(i)?.int32Value ?? 0)
            let at = date.timeIntervalSince1970
            let k = History.key(title, artist, album)
            var song = songs[k] ?? Song(title: title, artist: artist, album: album, last: 0, plays: 0)
            if at > song.last + 1 || count > song.plays {
                // a play the helper didn't hear (another device, or before it ran): into the recent ones too,
                // unless it's the end of one it heard itself
                if at > newestPlay + 1, !plays.contains(where: { History.key($0.title, $0.artist, $0.album) == k && abs($0.at - at) < 900 }) {
                    caught.append(Play(title: title, artist: artist, album: album, at: at))
                }
                song.last = max(song.last, at)
                song.plays = max(song.plays, count)
                songs[k] = song
                changed = true
            }
        }
        if !caught.isEmpty {
            plays = Array((plays + caught).sorted { $0.at > $1.at }.prefix(60))
        }
        if changed { save() }
        return changed
    }

    /// The newest 30 plays, for "recent".
    func recentJSON() -> String? {
        let p = plays.prefix(30).map { [$0.title, $0.artist, $0.album, Int($0.at)] as [Any] }
        guard let data = try? JSONSerialization.data(withJSONObject: ["v": 1, "p": p] as [String: Any]) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// The search index, deflated and in base64 (empty when there's nothing yet).
    func indexText() -> String? {
        var artists: [String] = [], albums: [String] = []
        var artistNo: [String: Int] = [:], albumNo: [String: Int] = [:]
        let cut = { (s: String) -> String in s.count > 120 ? String(s.prefix(120)) : s }
        var rows: [[Any]] = []
        for s in sorted.prefix(1200) {
            let a: Int
            if let n = artistNo[s.artist] { a = n } else { a = artists.count; artistNo[s.artist] = a; artists.append(cut(s.artist)) }
            let l: Int
            if let n = albumNo[s.album] { l = n } else { l = albums.count; albumNo[s.album] = l; albums.append(cut(s.album)) }
            rows.append([cut(s.title), a, l, Int(s.last), s.plays])
        }
        guard !rows.isEmpty else { return nil }
        let index: [String: Any] = ["v": 1, "a": artists, "l": albums, "s": rows]
        guard let json = try? JSONSerialization.data(withJSONObject: index),
              let packed = try? (json as NSData).compressed(using: .zlib) else { return nil }   // raw DEFLATE
        return (packed as Data).base64EncodedString()
    }
}

// MARK: - prices, for the player's side panel (only while a page has it turned on)
//
// Bitcoin and Solana from CoinGecko, the Vanguard FTSE All-World (VWCE, on Xetra) from Yahoo Finance,
// all in US dollars: VWCE trades in euros, so it's turned into dollars at the current rate (its change
// over the day stays its own, in euros). Fetched here, not by the page: a browser isn't allowed to
// read Yahoo's answers from another site.
// Once a minute, while it's wanted:
//   {"type":"quotes", "at": ms, "items": [{"id":"BTC", "name", "price", "currency", "change" (24h, %), "spark": [prices]}, …]}

final class Quotes {
    private(set) var last: [String: Any]?
    private var timer: Timer?
    var onUpdate: (([String: Any]) -> Void)?
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15
        config.httpAdditionalHeaders = ["User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"]
        return URLSession(configuration: config)
    }()

    var wanted: Bool { timer != nil }

    /// Call on the main thread.
    func want(_ on: Bool) {
        if on, timer == nil {
            fetch()
            timer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in self?.fetch() }
        } else if !on {
            timer?.invalidate()
            timer = nil
        }
    }

    private static func finite(_ x: Any?) -> Double? {
        guard let n = x as? NSNumber else { return nil }
        let d = n.doubleValue
        return d.isFinite ? d : nil
    }

    private func fetch() {
        let group = DispatchGroup()
        var crypto: [[String: Any]] = [], etf: [String: Any]?, eurusd: Double?
        let lock = NSLock()

        group.enter()
        let cg = URL(string: "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin,solana&sparkline=true&price_change_percentage=24h")!
        session.dataTask(with: cg) { data, _, _ in
            defer { group.leave() }
            guard let data, let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return }
            var out: [[String: Any]] = []
            for c in list {
                guard let price = Quotes.finite(c["current_price"]) else { continue }
                let symbol = ((c["symbol"] as? String) ?? "").uppercased()
                var item: [String: Any] = ["id": symbol, "name": (c["name"] as? String) ?? symbol, "price": price, "currency": "USD"]
                if let ch = Quotes.finite(c["price_change_percentage_24h"]) { item["change"] = ch }
                if let spark = (c["sparkline_in_7d"] as? [String: Any])?["price"] as? [Any] {
                    item["spark"] = Array(spark.compactMap { Quotes.finite($0) }.suffix(25))
                }
                out.append(item)
            }
            out.sort { ($0["id"] as? String ?? "") == "BTC" && ($1["id"] as? String ?? "") != "BTC" }
            lock.lock(); crypto = out; lock.unlock()
        }.resume()

        group.enter()
        let yf = URL(string: "https://query1.finance.yahoo.com/v8/finance/chart/VWCE.DE?range=1d&interval=15m")!
        session.dataTask(with: yf) { data, _, _ in
            defer { group.leave() }
            guard let data, let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let result = ((root["chart"] as? [String: Any])?["result"] as? [Any])?.first as? [String: Any],
                  let meta = result["meta"] as? [String: Any], let price = Quotes.finite(meta["regularMarketPrice"]) else { return }
            var item: [String: Any] = ["id": "VWCE", "name": "FTSE All-World", "price": price, "currency": (meta["currency"] as? String) ?? "EUR"]
            if let prev = Quotes.finite(meta["chartPreviousClose"]) ?? Quotes.finite(meta["previousClose"]), prev > 0 {
                item["change"] = (price / prev - 1) * 100
            }
            if let quote = ((result["indicators"] as? [String: Any])?["quote"] as? [Any])?.first as? [String: Any],
               let close = quote["close"] as? [Any] {
                item["spark"] = close.compactMap { Quotes.finite($0) }
            }
            lock.lock(); etf = item; lock.unlock()
        }.resume()

        // the euro in dollars, for VWCE
        group.enter()
        let fx = URL(string: "https://query1.finance.yahoo.com/v8/finance/chart/EURUSD=X?range=1d&interval=1h")!
        session.dataTask(with: fx) { data, _, _ in
            defer { group.leave() }
            guard let data, let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let result = ((root["chart"] as? [String: Any])?["result"] as? [Any])?.first as? [String: Any],
                  let meta = result["meta"] as? [String: Any], let rate = Quotes.finite(meta["regularMarketPrice"]), rate > 0.5, rate < 2 else { return }
            lock.lock(); eurusd = rate; lock.unlock()
        }.resume()

        group.notify(queue: .main) { [weak self] in
            guard let self else { return }
            var items = crypto
            if var etf {
                // into dollars, when the rate came; else as it is, in euros
                if let rate = eurusd, (etf["currency"] as? String) == "EUR" {
                    if let p = etf["price"] as? Double { etf["price"] = p * rate }
                    if let spark = etf["spark"] as? [Double] { etf["spark"] = spark.map { $0 * rate } }
                    etf["currency"] = "USD"
                }
                items.append(etf)
            }
            guard !items.isEmpty else { return }
            let message: [String: Any] = ["type": "quotes", "at": Int(Date().timeIntervalSince1970 * 1000), "items": items]
            self.last = message
            self.onUpdate?(message)
        }
    }
}

// MARK: - the app

final class Helper: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let sound = SoundQueue()
    private let local = Server(kind: .local, port: PORT)
    private let remote = Server(kind: .remote, port: REMOTE_PORT)
    private let music = Music()
    private var tap: AnyObject?          // TapSource, where there is one
    private var stream: StreamSource?
    private var sampleRate: Double = 48000
    private var audioState = "off", audioSource = "", audioMessage = ""
    private var track = Track()
    private var artID = "", art: String?
    private var pages = 0, phones = 0
    private var pageState: [String: Any]?
    private var quietSince: Date?
    private var qr: (url: String, image: NSImage, dataURL: String)?
    private let lanyard = Lanyard()
    private var published: (state: String, id: String, at: Date, position: Double)?
    private let history = History()
    private let quotes = Quotes()
    private var heard = (id: "", seconds: 0.0, logged: false, position: 0.0)
    private var lastPoll = Date()
    private var indexSent = "", indexPieces = 0, indexDirty = true
    private var historyOn: Bool {
        get { UserDefaults.standard.object(forKey: "historyOn") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "historyOn") }
    }
    private var sharing: Bool { liveOn && historyOn && lanyard.key != nil }
    private var liveOn: Bool {
        get { UserDefaults.standard.bool(forKey: "liveOn") }
        set { UserDefaults.standard.set(newValue, forKey: "liveOn") }
    }
    private var statusItem: NSStatusItem!
    private let menu = NSMenu()
    private var sender: DispatchSourceTimer?
    private var onlyMusic: Bool {
        get { UserDefaults.standard.bool(forKey: "onlyMusic") }
        set { UserDefaults.standard.set(newValue, forKey: "onlyMusic") }
    }
    private var remoteOn: Bool {
        get { UserDefaults.standard.bool(forKey: "remoteOn") }
        set { UserDefaults.standard.set(newValue, forKey: "remoteOn") }
    }
    /// the secret part of the phone's address: made once, kept
    private var token: String {
        if let t = UserDefaults.standard.string(forKey: "remoteToken"), t.count >= 16 { return t }
        let alphabet = Array("abcdefghijkmnpqrstuvwxyz23456789")
        let t = String((0..<20).map { _ in alphabet.randomElement()! })
        UserDefaults.standard.set(t, forKey: "remoteToken")
        return t
    }
    private var remoteURL: String { "http://\(lanAddress() ?? ProcessInfo.processInfo.hostName):\(REMOTE_PORT)/r/\(token)" }

    func applicationDidFinishLaunching(_ notification: Notification) {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = statusItem.button {
            button.image = NSImage(systemSymbolName: "waveform", accessibilityDescription: "stole.cc Helper")
            button.image?.isTemplate = true
        }
        menu.delegate = self
        statusItem.menu = menu

        // ---- the player page in this Mac's browser ----
        local.onOpen = { [weak self] client in
            // runs on the server's queue: read the state on main, then greet
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                let hello: [String: Any] = ["type": "hello", "version": 2, "sampleRate": self.sampleRate, "audio": self.audioJSON, "music": self.track.json, "remote": self.remoteJSON]
                let art: [String: Any] = ["type": "art", "id": self.artID, "data": self.art ?? NSNull()]
                self.local.queue.async {
                    client.sendJSON(hello)
                    client.sendJSON(art)
                }
            }
        }
        local.onMessage = { [weak self] message in
            guard let self, let cmd = message["cmd"] as? String else { return }
            switch cmd {
            case "state":
                // what the screen shows: the phone wants to know
                var state = message
                state["cmd"] = nil
                state["type"] = "page"
                self.pageState = state
                self.remote.broadcastJSON(state)
            case "remote":
                self.setRemote((message["value"] as? Bool) ?? !self.remoteOn)
            case "quotes":
                let on = (message["value"] as? Bool) ?? true
                self.quotes.want(on)
                if on, let last = self.quotes.last { self.local.broadcastJSON(last) }
            default:
                self.control(cmd, message["value"])
            }
        }
        local.onCount = { [weak self] n in
            guard let self else { return }
            self.pages = n
            if n == 0 { self.pageState = nil; self.remote.broadcastJSON(["type": "page", "connected": false]); self.quotes.want(false) }
        }
        local.start()

        // ---- the phone ----
        remote.token = token
        remote.page = remotePage()
        remote.onOpen = { [weak self] client in
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                let hello: [String: Any] = ["type": "hello", "role": "remote", "music": self.track.json, "art": ["id": self.artID, "data": self.art ?? NSNull()] as [String: Any], "page": self.pageState ?? NSNull()]
                self.remote.queue.async { client.sendJSON(hello) }
            }
        }
        remote.onMessage = { [weak self] message in
            guard let self, let cmd = message["cmd"] as? String else { return }
            switch cmd {
            case "style", "lyrics", "info", "colours", "drops":
                // for the screen: passed on to the player page
                self.local.broadcastJSON(["type": "control", "cmd": cmd, "value": message["value"] ?? NSNull()])
            default:
                self.control(cmd, message["value"])
            }
        }
        remote.onCount = { [weak self] n in
            guard let self else { return }
            self.phones = n
            self.local.broadcastJSON(self.remoteJSON)
        }
        if remoteOn { remote.start() }

        startListening()
        watchOutputDevice()

        // the sound, every 10 ms, to this Mac's pages only
        let sender = DispatchSource.makeTimerSource(queue: local.queue)
        sender.schedule(deadline: .now(), repeating: .milliseconds(10), leeway: .milliseconds(2))
        sender.setEventHandler { [weak self] in
            guard let self else { return }
            let samples = self.sound.take()
            guard !samples.isEmpty, self.local.hasClients else { return }
            let data = samples.withUnsafeBufferPointer { Data(buffer: $0) }
            self.local.broadcast(0x2, data)
        }
        sender.resume()
        self.sender = sender

        // what's playing, every second, and at once when Music says something changed
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.poll(force: false) }
        music.listen { [weak self] in self?.poll(force: true) }
        quotes.onUpdate = { [weak self] message in self?.local.broadcastJSON(message) }
        poll(force: true)

        // what was played: Apple Music's library now and every half hour, the index out every ten minutes
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in self?.readLibrary() }
        Timer.scheduledTimer(withTimeInterval: 30 * 60, repeats: true) { [weak self] _ in self?.readLibrary() }
        Timer.scheduledTimer(withTimeInterval: 10 * 60, repeats: true) { [weak self] _ in self?.publishIndex() }
    }

    // ---- what was played, on stole.cc ----

    private func readLibrary() {
        if history.readLibrary() { indexDirty = true; publishRecent() }
        publishIndex()
    }

    /// The newest plays: after every song.
    private func publishRecent() {
        guard sharing, let text = history.recentJSON() else { return }
        lanyard.put("recent", text)
    }

    /// The search index: when it changed, at most every ten minutes (and once at the start).
    private func publishIndex(force: Bool = false) {
        guard sharing, indexDirty || force, let text = history.indexText() else { return }
        indexDirty = false
        guard text != indexSent || force else { return }
        let size = 28000
        var pieces: [String] = []
        var i = text.startIndex
        while i < text.endIndex {
            let j = text.index(i, offsetBy: size, limitedBy: text.endIndex) ?? text.endIndex
            pieces.append(String(text[i..<j]))
            i = j
        }
        for (n, piece) in pieces.enumerated() { lanyard.put("hist\(n)", piece) }
        if indexPieces > pieces.count { for n in pieces.count..<indexPieces { lanyard.delete("hist\(n)") } }
        let meta: [String: Any] = ["v": 1, "n": pieces.count, "z": "deflate-raw", "at": Int(Date().timeIntervalSince1970), "count": min(history.count, 1200)]
        if let data = try? JSONSerialization.data(withJSONObject: meta), let m = String(data: data, encoding: .utf8) {
            // the pieces first, then what says how many there are
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.lanyard.put("hist", m) }
        }
        indexSent = text
        indexPieces = pieces.count
    }

    /// Takes the history off stole.cc.
    private func unpublishHistory() {
        guard lanyard.key != nil else { return }
        lanyard.delete("recent")
        lanyard.delete("hist")
        for n in 0..<max(indexPieces, 1) { lanyard.delete("hist\(n)") }
        indexSent = ""
        indexPieces = 0
    }

    @objc private func toggleHistory() {
        if historyOn { unpublishHistory() }
        historyOn.toggle()
        if sharing { indexDirty = true; publishRecent(); publishIndex(force: true) }
    }

    /// A song that played for 30 seconds (or half of it, if shorter) counts as played.
    private func listen(_ now: Track) {
        let date = Date()
        let dt = min(2, date.timeIntervalSince(lastPoll))
        lastPoll = date
        guard now.state == "playing", !now.title.isEmpty else { return }
        // another song, or the same one again from the start
        if now.id != heard.id || (now.position < 5 && heard.position > now.position + 10) {
            heard = (now.id, 0, false, now.position)
        }
        heard.seconds += dt
        heard.position = now.position
        let needed = now.duration > 0 ? min(30, now.duration / 2) : 30
        if !heard.logged, heard.seconds >= needed {
            heard.logged = true
            history.played(now)
            indexDirty = true
            publishRecent()
        }
    }

    // ---- live on stole.cc, through Lanyard ----

    /// What plays, when it changes (and every two minutes while it plays, so the page knows it's current).
    private func publishLive(_ t: Track, last: Bool = false) {
        guard liveOn, lanyard.key != nil else { return }
        let state = (t.state == "playing" || t.state == "paused") ? t.state : "off"
        let now = Date()
        if !last, let p = published, p.state == state, p.id == t.id {
            let expected = p.position + (state == "playing" ? now.timeIntervalSince(p.at) : 0)
            let jumped = abs(expected - t.position) > 5
            if !jumped && (state != "playing" || now.timeIntervalSince(p.at) < 120) { return }
        }
        published = (state, t.id, now, t.position)
        var value: [String: Any] = ["v": 1, "state": state, "at": Int(now.timeIntervalSince1970 * 1000)]
        if state != "off" {
            value["title"] = t.title; value["artist"] = t.artist; value["album"] = t.album
            value["duration"] = t.duration; value["position"] = t.position
        }
        guard let data = try? JSONSerialization.data(withJSONObject: value), let text = String(data: data, encoding: .utf8) else { return }
        lanyard.put("music", text, wait: last)
    }

    @objc private func toggleLive() {
        if lanyard.key == nil { askLanyard(); return }
        if liveOn { publishLive(Track(state: "off"), last: true); unpublishHistory() }
        liveOn.toggle()
        published = nil
        if liveOn { poll(force: true); indexDirty = true; publishRecent(); publishIndex(force: true) }
    }

    @objc private func askLanyard() {
        let alert = NSAlert()
        alert.messageText = "Live auf stole.cc"
        alert.informativeText = "Zeigt auf stole.cc, was gerade in Apple Music läuft und was zuletzt lief – über Lanyard, das dort schon deinen Discord-Status zeigt.\n\nDen Schlüssel bekommst du vom Lanyard-Bot auf Discord: schreib ihm „.apikey“."
        let box = NSView(frame: NSRect(x: 0, y: 0, width: 300, height: 58))
        let keyField = NSSecureTextField(frame: NSRect(x: 0, y: 32, width: 300, height: 24))
        keyField.placeholderString = "Lanyard-Schlüssel"
        keyField.stringValue = lanyard.key ?? ""
        let idField = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        idField.placeholderString = "Discord-ID"
        idField.stringValue = lanyard.userID
        box.addSubview(keyField)
        box.addSubview(idField)
        alert.accessoryView = box
        alert.addButton(withTitle: "Sichern")
        alert.addButton(withTitle: "Abbrechen")
        if lanyard.key != nil { alert.addButton(withTitle: "Schlüssel löschen") }
        NSApp.activate(ignoringOtherApps: true)
        alert.window.initialFirstResponder = keyField
        switch alert.runModal() {
        case .alertFirstButtonReturn:
            lanyard.key = keyField.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            let id = idField.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            if !id.isEmpty { lanyard.userID = id }
            liveOn = lanyard.key != nil
            published = nil
            if liveOn { poll(force: true); indexDirty = true; publishRecent(); publishIndex(force: true) }
        case .alertThirdButtonReturn:
            if liveOn { publishLive(Track(state: "off"), last: true); unpublishHistory() }
            lanyard.key = nil
            liveOn = false
        default: break
        }
    }

    /// next / previous / playpause / volume, from the page or the phone
    private func control(_ cmd: String, _ value: Any?) {
        music.command(cmd, value: value)
        // look again soon, so both hear about the new song (or volume) right away
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.poll(force: true) }
    }

    private func broadcastBoth(_ object: [String: Any]) {
        local.broadcastJSON(object)
        remote.broadcastJSON(object)
    }

    // ---- the phone as the remote ----

    private var remoteJSON: [String: Any] {
        guard remoteOn else { return ["type": "remote", "enabled": false] }
        let url = remoteURL
        if qr?.url != url, let made = qrCode(url) { qr = (url, made.image, made.dataURL) }
        return ["type": "remote", "enabled": true, "url": url, "qr": qr?.dataURL ?? "", "phones": phones]
    }

    private func setRemote(_ on: Bool) {
        remoteOn = on
        if on { remote.token = token; remote.start() } else { remote.stop() }
        local.broadcastJSON(remoteJSON)
    }

    private func remotePage() -> Data {
        if let url = Bundle.main.url(forResource: "remote", withExtension: "html"), let data = try? Data(contentsOf: url) { return data }
        return Data("<!doctype html><meta name=viewport content='width=device-width'><title>stole.cc remote</title><p style='font:16px system-ui;padding:24px'>The remote page is missing from the app. Build it with helper/build.sh.</p>".utf8)
    }

    @objc private func showQR() {
        guard remoteOn, let made = qrCode(remoteURL, scale: 10) else { return }
        let alert = NSAlert()
        alert.messageText = "Handy als Fernbedienung"
        alert.informativeText = "Mit der Kamera des Handys scannen (gleiches WLAN wie der Mac):\n\(remoteURL)"
        let view = NSImageView(frame: NSRect(x: 0, y: 0, width: 240, height: 240))
        view.image = made.image
        view.imageScaling = .scaleProportionallyUpOrDown
        alert.accessoryView = view
        alert.addButton(withTitle: "Fertig")
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
    }

    // ---- listening ----

    private var audioJSON: [String: Any] {
        ["type": "audio", "state": audioState, "source": audioSource, "sampleRate": sampleRate, "message": audioMessage]
    }

    private func setAudio(_ state: String, _ source: String, _ message: String = "") {
        audioState = state; audioSource = source; audioMessage = message
        local.broadcastJSON(audioJSON)
    }

    private func startListening() {
        stopListening()
        let musicApp = NSRunningApplication.runningApplications(withBundleIdentifier: MUSIC_BUNDLE).first
        if #available(macOS 14.2, *) {
            let t = TapSource(sound: sound)
            do {
                try t.start(onlyPID: onlyMusic ? musicApp?.processIdentifier : nil)
                tap = t
                sampleRate = t.sampleRate
                setAudio("on", "tap")
                return
            } catch {
                audioMessage = "\(error)"
            }
        }
        let s = StreamSource(sound: sound)
        s.onStop = { [weak self] error in DispatchQueue.main.async { self?.setAudio("off", "stream", "\(error)") } }
        stream = s
        sampleRate = s.sampleRate
        s.start(onlyBundle: onlyMusic ? MUSIC_BUNDLE : nil) { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    let denied = (error as NSError).code == -3801  // SCStreamError.userDeclined
                    self.setAudio(denied ? "denied" : "off", "stream", "\(error)")
                } else {
                    self.setAudio("on", "stream")
                }
            }
        }
    }

    private func stopListening() {
        if #available(macOS 14.2, *) { (tap as? TapSource)?.stop() }
        tap = nil
        stream?.stop()
        stream = nil
    }

    /// When the sound goes elsewhere (headphones in or out), listen there.
    private func watchOutputDevice() {
        var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &address, DispatchQueue.main) { [weak self] _, _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self?.startListening() }
        }
    }

    // ---- Apple Music ----

    private func poll(force: Bool) {
        var now = music.now()
        // when the script couldn't name the song, what Music told everyone stands in (not when Music
        // isn't running at all, or the helper isn't allowed to ask it)
        if now.title.isEmpty, now.state != "denied", now.state != "off" || !now.error.isEmpty, let told = music.toldNow() {
            let state = ["playing", "paused", "stopped"].contains(now.state) ? now.state : told.state
            if state != "stopped" {
                now.title = told.title; now.artist = told.artist; now.album = told.album
                now.duration = now.duration > 0 ? now.duration : told.duration
                now.position = now.position > 0 ? now.position : told.position
                now.id = told.id
                now.state = state
            }
        }
        if !now.title.isEmpty { now.error = "" }
        let changed = now.state != track.state || now.id != track.id || now.title != track.title || now.volume != track.volume
        let moved = abs(now.position - track.position) > 0.01
        track = now
        if changed || moved || force { broadcastBoth(now.json) }
        publishLive(now)
        listen(now)
        if (now.state == "playing" || now.state == "paused"), now.id != artID {
            artID = now.id
            art = music.artwork()
            broadcastBoth(["type": "art", "id": artID, "data": art ?? NSNull()])
        }
        // sound that stays silent while Music plays: most likely the permission is missing
        if audioState == "on" || audioState == "silent" {
            if now.state == "playing" && sound.level < 1e-6 {
                if quietSince == nil { quietSince = Date() }
                if let q = quietSince, Date().timeIntervalSince(q) > 4, audioState != "silent" {
                    setAudio("silent", audioSource, "Music plays, but no sound arrives: allow system audio recording for stole.cc Helper.")
                }
            } else {
                quietSince = nil
                if audioState == "silent" { setAudio("on", audioSource) }
            }
        }
    }

    // ---- the menu ----

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let title = NSMenuItem(title: "stole.cc Helper", action: nil, keyEquivalent: "")
        title.isEnabled = false
        menu.addItem(title)

        let soundLine: String
        switch audioState {
        case "on": soundLine = "Ton: läuft (\(Int(sampleRate / 1000)) kHz, \(audioSource == "tap" ? "Core Audio" : "ScreenCaptureKit"))"
        case "silent": soundLine = "Ton: kommt nichts an – Berechtigung prüfen"
        case "denied": soundLine = "Ton: keine Berechtigung"
        default: soundLine = "Ton: aus" + (audioMessage.isEmpty ? "" : " – \(audioMessage)")
        }
        menu.addItem(info(soundLine))
        let musicLine: String
        switch track.state {
        case "playing" where track.title.isEmpty, "paused" where track.title.isEmpty: musicLine = "Apple Music: \(track.state == "playing" ? "spielt" : "pausiert"), aber kein Titel lesbar"
        case "playing", "paused": musicLine = "\(track.state == "playing" ? "▶︎" : "❚❚") \(track.title) – \(track.artist)"
        case "denied": musicLine = "Apple Music: keine Berechtigung"
        case "stopped": musicLine = "Apple Music: gestoppt"
        default: musicLine = "Apple Music: nicht geöffnet"
        }
        menu.addItem(info(musicLine))
        if !track.error.isEmpty { menu.addItem(info("Music sagt: \(track.error.prefix(90))")) }
        menu.addItem(info(local.error.map { "Server: \($0)" } ?? (pages == 1 ? "1 Seite verbunden" : "\(pages) Seiten verbunden")))
        menu.addItem(.separator())

        menu.addItem(item("stole.cc/player öffnen", #selector(openPlayer), "o"))
        let phone = item("Handy als Fernbedienung", #selector(toggleRemote), "")
        phone.state = remoteOn ? .on : .off
        menu.addItem(phone)
        if remoteOn {
            menu.addItem(item("QR-Code fürs Handy …", #selector(showQR), ""))
            menu.addItem(info(remote.error.map { "Fernbedienung: \($0)" } ?? (phones == 1 ? "1 Handy verbunden" : "\(phones) Handys verbunden")))
        }
        let live = item("Live auf stole.cc zeigen", #selector(toggleLive), "")
        live.state = liveOn && lanyard.key != nil ? .on : .off
        menu.addItem(live)
        if liveOn, lanyard.key != nil {
            menu.addItem(info(lanyard.lastError.map { "Lanyard: \($0)" } ?? (lanyard.lastOK != nil ? "Lanyard: aktuell" : "Lanyard: wartet auf Musik")))
            let recent = item("„Zuletzt gehört“ auf stole.cc", #selector(toggleHistory), "")
            recent.state = historyOn ? .on : .off
            menu.addItem(recent)
            if historyOn {
                menu.addItem(info(history.libraryError.map { "Verlauf: \($0)" } ?? "Verlauf: \(history.count) Songs"))
            }
        }
        menu.addItem(item(lanyard.key == nil ? "Lanyard-Schlüssel eingeben …" : "Lanyard-Schlüssel …", #selector(askLanyard), ""))
        let only = item("Nur Apple Music hören", #selector(toggleOnlyMusic), "")
        only.state = onlyMusic ? .on : .off
        menu.addItem(only)
        if #available(macOS 13.0, *) {
            let login = item("Beim Anmelden starten", #selector(toggleLogin), "")
            login.state = SMAppService.mainApp.status == .enabled ? .on : .off
            menu.addItem(login)
        }
        menu.addItem(item("Neu verbinden", #selector(restart), "r"))
        menu.addItem(item("Datenschutz-Einstellungen …", #selector(openPrivacy), ""))
        menu.addItem(.separator())
        menu.addItem(item("Beenden", #selector(quit), "q"))
    }

    private func info(_ text: String) -> NSMenuItem {
        let i = NSMenuItem(title: text, action: nil, keyEquivalent: "")
        i.isEnabled = false
        return i
    }

    private func item(_ title: String, _ action: Selector, _ key: String) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.target = self
        return i
    }

    @objc private func openPlayer() { NSWorkspace.shared.open(local.error == nil ? LOCAL_PLAYER_URL : PLAYER_URL) }
    @objc private func toggleOnlyMusic() { onlyMusic.toggle(); startListening() }
    @objc private func toggleRemote() { setRemote(!remoteOn); if remoteOn { showQR() } }
    @objc private func restart() { startListening(); poll(force: true) }
    @objc private func quit() { publishLive(Track(state: "off"), last: true); stopListening(); NSApp.terminate(nil) }

    @objc private func toggleLogin() {
        if #available(macOS 13.0, *) {
            do {
                if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() } else { try SMAppService.mainApp.register() }
            } catch {
                let alert = NSAlert()
                alert.messageText = "Konnte den Anmeldestart nicht ändern"
                alert.informativeText = "\(error)"
                alert.runModal()
            }
        }
    }

    @objc private func openPrivacy() {
        let pane = audioSource == "stream" ? "Privacy_ScreenCapture" : "Privacy_AudioCapture"
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?\(pane)") { NSWorkspace.shared.open(url) }
    }

    func applicationWillTerminate(_ notification: Notification) { stopListening() }
}

let app = NSApplication.shared
let helper = Helper()
app.delegate = helper
app.setActivationPolicy(.accessory)
app.run()
