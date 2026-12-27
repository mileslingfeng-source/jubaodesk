import ReplayKit
import Foundation
import CoreImage
import CoreMedia
import UIKit

private let kNotifyBroadcastStarted = "top.agentsai.jubaodesk.broadcastStarted" as CFString
private let kNotifyBroadcastStopped = "top.agentsai.jubaodesk.broadcastStopped" as CFString
private let kNotifyControllerChanged = "top.agentsai.jubaodesk.controllerChanged" as CFString
private let kNotifyPointerHint = "top.agentsai.jubaodesk.pointerHint" as CFString
private let kNotifyStopBroadcast = "top.agentsai.jubaodesk.stopBroadcast" as CFString

private func broadcastStopDarwinCallback(
    _ center: CFNotificationCenter?,
    _ observer: UnsafeMutableRawPointer?,
    _ name: CFNotificationName?,
    _ object: UnsafeRawPointer?,
    _ userInfo: CFDictionary?
) {
    SampleHandler.activeHandler?.requestStopFromHostApp()
}

final class SampleHandler: RPBroadcastSampleHandler {
    internal static weak var activeHandler: SampleHandler?

    // Reuse a single GPU-backed CIContext to stay well within the ~50MB iOS Extension memory cap
    private let ciContext = CIContext(options: [.useSoftwareRenderer: false])
    private let encodeQueue = DispatchQueue(label: "top.agentsai.jubaodesk.ios.encode", qos: .userInitiated)
    private let stateLock = NSLock()

    private var urlSession: URLSession?
    private var wsTask: URLSessionWebSocketTask?
    private var pingTimer: DispatchSourceTimer?
    private var sharedDefaults: UserDefaults?

    private var wsBase: String = "wss://desk.agentsai.top"
    private var deviceId: String = ""
    private var hostSecret: String = ""
    private var appVersion: String = "1.8.8"
    private var quality: String = "auto"

    private var streaming: Bool = false
    private var stopped: Bool = false
    private var encodingBusy: Bool = false
    private var inFlightFrames: Int = 0
    private var lastFrameSentAt: TimeInterval = 0
    private var reconnectDelaySec: TimeInterval = 1.5

    private let maxInFlightFrames = 2
    private let ackTimeoutSec: TimeInterval = 1.5

    private func resolveAppGroupId() -> String {
        if let configured = Bundle.main.object(forInfoDictionaryKey: "JBAppGroupId") as? String,
           !configured.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return configured
        }
        let extId = Bundle.main.bundleIdentifier ?? "com.jubaodesk.mobile.BroadcastUpload"
        let mainId: String
        if extId.hasSuffix(".BroadcastUpload") {
            mainId = String(extId.dropLast(".BroadcastUpload".count))
        } else {
            mainId = extId
        }
        return "group.\(mainId)"
    }

    private func postDarwin(_ name: CFString) {
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        CFNotificationCenterPostNotification(center, CFNotificationName(name), nil, nil, true)
    }

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        SampleHandler.activeHandler = self
        stopped = false
        streaming = false
        inFlightFrames = 0

        let groupId = resolveAppGroupId()
        sharedDefaults = UserDefaults(suiteName: groupId)

        guard let defaults = sharedDefaults else {
            finishBroadcastWithError(NSError(
                domain: "JubaoDeskBroadcast",
                code: -1,
                userInfo: [NSLocalizedDescriptionKey: "无法访问 App Group 共享配置，请在主 App 中重新开启"]
            ))
            return
        }

        wsBase = defaults.string(forKey: "jb_ws_base") ?? "wss://desk.agentsai.top"
        deviceId = defaults.string(forKey: "jb_device_id") ?? ""
        hostSecret = defaults.string(forKey: "jb_host_secret") ?? ""
        quality = defaults.string(forKey: "jb_quality") ?? "auto"
        appVersion = defaults.string(forKey: "jb_app_version") ?? "1.8.8"

        guard deviceId.count >= 6, hostSecret.count >= 16 else {
            defaults.set("请先在 JubaoDesk 主应用中进入「手机被控」再开启共享", forKey: "jb_last_error")
            defaults.synchronize()
            finishBroadcastWithError(NSError(
                domain: "JubaoDeskBroadcast",
                code: -2,
                userInfo: [NSLocalizedDescriptionKey: "请先在 JubaoDesk 主应用中进入「手机被控」再开启屏幕共享"]
            ))
            return
        }

        defaults.set(true, forKey: "jb_broadcasting")
        defaults.set(false, forKey: "jb_controlling")
        defaults.set("", forKey: "jb_controller_name")
        defaults.set(false, forKey: "jb_stop_requested")
        defaults.set("", forKey: "jb_last_error")
        defaults.synchronize()
        postDarwin(kNotifyBroadcastStarted)

        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let observer = Unmanaged.passUnretained(self).toOpaque()
        CFNotificationCenterAddObserver(
            center,
            observer,
            broadcastStopDarwinCallback,
            kNotifyStopBroadcast,
            nil,
            .deliverImmediately
        )

        connectWebSocket()
    }

    internal func requestStopFromHostApp() {
        cleanupTransport()
        finishBroadcastWithError(NSError(
            domain: "JubaoDeskBroadcast",
            code: 0,
            userInfo: [NSLocalizedDescriptionKey: "您已在 JubaoDesk 中停止屏幕共享"]
        ))
    }

    override func broadcastPaused() {
        stateLock.lock()
        streaming = false
        stateLock.unlock()
    }

    override func broadcastResumed() {
        // Streaming resumes automatically when controller is active
    }

    override func broadcastFinished() {
        cleanupTransport()
    }

    private func cleanupTransport() {
        stateLock.lock()
        if stopped {
            stateLock.unlock()
            return
        }
        stopped = true
        streaming = false
        inFlightFrames = 0
        stateLock.unlock()

        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let observer = Unmanaged.passUnretained(self).toOpaque()
        CFNotificationCenterRemoveEveryObserver(center, observer)

        pingTimer?.cancel()
        pingTimer = nil

        wsTask?.cancel(with: .normalClosure, reason: nil)
        wsTask = nil
        urlSession?.invalidateAndCancel()
        urlSession = nil

        if let defaults = sharedDefaults {
            defaults.set(false, forKey: "jb_broadcasting")
            defaults.set(false, forKey: "jb_controlling")
            defaults.set("", forKey: "jb_controller_name")
            defaults.set(false, forKey: "jb_pointer_active")
            defaults.synchronize()
        }
        postDarwin(kNotifyPointerHint)
        postDarwin(kNotifyBroadcastStopped)

        if SampleHandler.activeHandler === self {
            SampleHandler.activeHandler = nil
        }
    }

    private func connectWebSocket() {
        stateLock.lock()
        if stopped {
            stateLock.unlock()
            return
        }
        stateLock.unlock()

        pingTimer?.cancel()
        pingTimer = nil
        wsTask?.cancel(with: .goingAway, reason: nil)
        wsTask = nil
        urlSession?.invalidateAndCancel()

        let cleanBase = wsBase.hasSuffix("/") ? String(wsBase.dropLast()) : wsBase
        let encodedSecret = hostSecret.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? hostSecret
        guard let url = URL(string: "\(cleanBase)/ws/mobile?role=host&deviceId=\(deviceId)&hostSecret=\(encodedSecret)&deviceType=ios") else {
            return
        }

        let cfg = URLSessionConfiguration.ephemeral
        cfg.waitsForConnectivity = true
        cfg.timeoutIntervalForRequest = 15
        let session = URLSession(configuration: cfg)
        urlSession = session

        var req = URLRequest(url: url)
        req.setValue("JubaoDesk-Mobile/\(appVersion)", forHTTPHeaderField: "User-Agent")

        let task = session.webSocketTask(with: req)
        wsTask = task
        task.resume()
        reconnectDelaySec = 1.5

        startPingLoop(task: task)
        receiveNextMessage(task: task)
    }

    private func startPingLoop(task: URLSessionWebSocketTask) {
        let timer = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .utility))
        timer.schedule(deadline: .now() + 25, repeating: 25)
        timer.setEventHandler { [weak self, weak task] in
            guard let self = self, let task = task else { return }
            self.stateLock.lock()
            let isStopped = self.stopped
            self.stateLock.unlock()
            if isStopped { return }
            task.sendPing { _ in }
        }
        timer.resume()
        pingTimer = timer
    }

    private func receiveNextMessage(task: URLSessionWebSocketTask) {
        task.receive { [weak self, weak task] result in
            guard let self = self, let task = task else { return }
            switch result {
            case .success(let message):
                if case .string(let text) = message {
                    self.handleControlText(text, task: task)
                }
                self.receiveNextMessage(task: task)
            case .failure:
                self.handleSocketDisconnect(task: task)
            }
        }
    }

    private func handleSocketDisconnect(task: URLSessionWebSocketTask) {
        stateLock.lock()
        let isCurrent = (wsTask === task)
        let isStopped = stopped
        if isCurrent {
            streaming = false
            inFlightFrames = 0
        }
        stateLock.unlock()

        guard isCurrent, !isStopped else { return }
        if let defaults = sharedDefaults {
            defaults.set(false, forKey: "jb_controlling")
            defaults.set("", forKey: "jb_controller_name")
            defaults.set(false, forKey: "jb_pointer_active")
            defaults.synchronize()
        }
        postDarwin(kNotifyPointerHint)
        postDarwin(kNotifyControllerChanged)

        let delay = reconnectDelaySec
        reconnectDelaySec = min(15.0, reconnectDelaySec * 1.6)
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + delay) { [weak self] in
            self?.connectWebSocket()
        }
    }

    private func handleControlText(_ text: String, task: URLSessionWebSocketTask) {
        guard let data = text.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = obj["type"] as? String else {
            return
        }

        switch type {
        case "ping":
            task.send(.string("{\"type\":\"pong\"}")) { _ in }
        case "session_start":
            let reqQ = (obj["quality"] as? String) ?? ""
            let ctrlName = (obj["clientName"] as? String) ?? "电脑主控"
            stateLock.lock()
            if reqQ == "auto" || reqQ == "best" || reqQ == "speed" {
                quality = reqQ
            }
            streaming = true
            inFlightFrames = 0
            stateLock.unlock()
            if let defaults = sharedDefaults {
                defaults.set(true, forKey: "jb_controlling")
                defaults.set(ctrlName, forKey: "jb_controller_name")
                defaults.synchronize()
            }
            postDarwin(kNotifyControllerChanged)
        case "session_end":
            stateLock.lock()
            streaming = false
            inFlightFrames = 0
            stateLock.unlock()
            if let defaults = sharedDefaults {
                defaults.set(false, forKey: "jb_controlling")
                defaults.set("", forKey: "jb_controller_name")
                defaults.set(false, forKey: "jb_pointer_active")
                defaults.synchronize()
            }
            postDarwin(kNotifyPointerHint)
            postDarwin(kNotifyControllerChanged)
        case "quality_change":
            let reqQ = (obj["quality"] as? String) ?? "auto"
            if reqQ == "auto" || reqQ == "best" || reqQ == "speed" {
                stateLock.lock()
                quality = reqQ
                stateLock.unlock()
            }
        case "frame_ack":
            stateLock.lock()
            inFlightFrames = max(0, inFlightFrames - 1)
            stateLock.unlock()
        case "pointer_hint":
            let x = (obj["x"] as? Double) ?? 0.5
            let y = (obj["y"] as? Double) ?? 0.5
            let active = (obj["active"] as? Bool) ?? false
            if let defaults = sharedDefaults {
                defaults.set(max(0.0, min(1.0, x)), forKey: "jb_pointer_x")
                defaults.set(max(0.0, min(1.0, y)), forKey: "jb_pointer_y")
                defaults.set(active, forKey: "jb_pointer_active")
                defaults.synchronize()
            }
            postDarwin(kNotifyPointerHint)
        default:
            break
        }
    }

    private func qualityParams(_ q: String) -> (CGFloat, CGFloat) {
        switch q {
        case "speed":
            return (540.0, 0.45)
        case "best":
            return (1080.0, 0.70)
        default:
            return (720.0, 0.58)
        }
    }

    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
        guard sampleBufferType == .video else { return }

        let now = Date().timeIntervalSince1970
        stateLock.lock()
        if stopped || !streaming || encodingBusy {
            stateLock.unlock()
            return
        }
        if inFlightFrames >= maxInFlightFrames {
            if now - lastFrameSentAt > ackTimeoutSec {
                inFlightFrames = 0
            } else {
                stateLock.unlock()
                return
            }
        }
        guard let task = wsTask, let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else {
            stateLock.unlock()
            return
        }
        let curQuality = quality
        encodingBusy = true
        stateLock.unlock()

        encodeQueue.async { [weak self, weak task] in
            guard let self = self else { return }
            defer {
                self.stateLock.lock()
                self.encodingBusy = false
                self.stateLock.unlock()
            }
            guard let task = task else { return }

            autoreleasepool {
                let ciImage = CIImage(cvPixelBuffer: pixelBuffer)
                let srcRect = ciImage.extent
                guard srcRect.width > 0, srcRect.height > 0 else { return }

                let (targetShortEdge, jpegQuality) = self.qualityParams(curQuality)
                let shortEdge = min(srcRect.width, srcRect.height)
                let scale = shortEdge > targetShortEdge ? (targetShortEdge / shortEdge) : 1.0
                let scaledImage = scale < 0.999
                    ? ciImage.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
                    : ciImage

                guard let cgImage = self.ciContext.createCGImage(scaledImage, from: scaledImage.extent) else {
                    return
                }
                let uiImage = UIImage(cgImage: cgImage)
                guard let jpegData = uiImage.jpegData(compressionQuality: jpegQuality) else {
                    return
                }

                self.stateLock.lock()
                if self.stopped || !self.streaming {
                    self.stateLock.unlock()
                    return
                }
                self.inFlightFrames += 1
                self.lastFrameSentAt = Date().timeIntervalSince1970
                self.stateLock.unlock()

                task.send(.data(jpegData)) { [weak self] error in
                    if error != nil, let self = self {
                        self.stateLock.lock()
                        self.inFlightFrames = max(0, self.inFlightFrames - 1)
                        self.stateLock.unlock()
                    }
                }
            }
        }
    }
}
