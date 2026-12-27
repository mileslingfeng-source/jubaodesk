import Foundation
import Capacitor
import ReplayKit
import UIKit

private let kNotifyBroadcastStarted = "top.agentsai.jubaodesk.broadcastStarted" as CFString
private let kNotifyBroadcastStopped = "top.agentsai.jubaodesk.broadcastStopped" as CFString
private let kNotifyControllerChanged = "top.agentsai.jubaodesk.controllerChanged" as CFString
private let kNotifyPointerHint = "top.agentsai.jubaodesk.pointerHint" as CFString
private let kNotifyStopBroadcast = "top.agentsai.jubaodesk.stopBroadcast" as CFString

private func jubaoDarwinCallback(
    _ center: CFNotificationCenter?,
    _ observer: UnsafeMutableRawPointer?,
    _ name: CFNotificationName?,
    _ object: UnsafeRawPointer?,
    _ userInfo: CFDictionary?
) {
    guard let nameStr = name?.rawValue as String? else { return }
    DispatchQueue.main.async {
        JubaoDeskIosHostPlugin.activeInstance?.handleDarwinNotification(name: nameStr)
    }
}

@objc(JubaoDeskIosHostPlugin)
public class JubaoDeskIosHostPlugin: CAPPlugin {
    internal static weak var activeInstance: JubaoDeskIosHostPlugin?
    private var currentAppGroupId: String = ""

    private func resolveAppGroupId(_ explicit: String?) -> String {
        if let raw = explicit?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty {
            return raw
        }
        if !currentAppGroupId.isEmpty {
            return currentAppGroupId
        }
        let mainId = Bundle.main.bundleIdentifier ?? "top.agentsai.jubaodesk"
        return "group.\(mainId)"
    }

    private func sharedDefaults(_ explicit: String? = nil) -> UserDefaults? {
        let groupId = resolveAppGroupId(explicit)
        return UserDefaults(suiteName: groupId)
    }

    public override func load() {
        super.load()
        currentAppGroupId = resolveAppGroupId(nil)
        JubaoDeskIosHostPlugin.activeInstance = self

        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let observer = Unmanaged.passUnretained(self).toOpaque()
        let names: [CFString] = [
            kNotifyBroadcastStarted,
            kNotifyBroadcastStopped,
            kNotifyControllerChanged,
            kNotifyPointerHint
        ]
        for n in names {
            CFNotificationCenterAddObserver(
                center,
                observer,
                jubaoDarwinCallback,
                n,
                nil,
                .deliverImmediately
            )
        }
    }

    deinit {
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let observer = Unmanaged.passUnretained(self).toOpaque()
        CFNotificationCenterRemoveEveryObserver(center, observer)
        if JubaoDeskIosHostPlugin.activeInstance === self {
            JubaoDeskIosHostPlugin.activeInstance = nil
        }
    }

    internal func handleDarwinNotification(name: String) {
        guard let defaults = sharedDefaults() else { return }
        if name == (kNotifyPointerHint as String) {
            let x = defaults.double(forKey: "jb_pointer_x")
            let y = defaults.double(forKey: "jb_pointer_y")
            let active = defaults.bool(forKey: "jb_pointer_active")
            notifyListeners("pointerHint", data: [
                "x": x,
                "y": y,
                "active": active
            ])
            return
        }

        let broadcasting = defaults.bool(forKey: "jb_broadcasting")
        let controlling = defaults.bool(forKey: "jb_controlling")
        let controllerName = defaults.string(forKey: "jb_controller_name") ?? ""
        let lastError = defaults.string(forKey: "jb_last_error") ?? ""
        var payload: [String: Any] = [
            "hosting": broadcasting,
            "broadcasting": broadcasting,
            "controlling": controlling
        ]
        if !controllerName.isEmpty {
            payload["controllerName"] = controllerName
        }
        if !lastError.isEmpty {
            payload["error"] = lastError
        }
        notifyListeners("hostStateChange", data: payload)
    }

    @objc func getStatus(_ call: CAPPluginCall) {
        let groupId = resolveAppGroupId(call.getString("appGroupId"))
        let defaults = UserDefaults(suiteName: groupId)
        let broadcasting = defaults?.bool(forKey: "jb_broadcasting") ?? false
        let controlling = defaults?.bool(forKey: "jb_controlling") ?? false
        let controllerName = defaults?.string(forKey: "jb_controller_name") ?? ""

        var res: [String: Any] = [
            "supported": true,
            "broadcasting": broadcasting,
            "controlling": controlling
        ]
        if !controllerName.isEmpty {
            res["controllerName"] = controllerName
        }
        call.resolve(res)
    }

    @objc func prepareHost(_ call: CAPPluginCall) {
        let wsBase = call.getString("wsBase") ?? "wss://desk.agentsai.top"
        let deviceId = (call.getString("deviceId") ?? "").filter { $0.isNumber }
        let hostSecret = call.getString("hostSecret") ?? ""
        let quality = call.getString("quality") ?? "auto"
        let appVersion = call.getString("appVersion") ?? "1.8.8"
        let groupId = resolveAppGroupId(call.getString("appGroupId"))
        currentAppGroupId = groupId

        guard deviceId.count >= 6, hostSecret.count >= 16 else {
            call.reject("缺少有效的本机设备 ID 或通信密钥")
            return
        }
        guard let defaults = UserDefaults(suiteName: groupId) else {
            call.reject("无法初始化 App Group 共享容器：\(groupId)")
            return
        }

        defaults.set(wsBase, forKey: "jb_ws_base")
        defaults.set(deviceId, forKey: "jb_device_id")
        defaults.set(hostSecret, forKey: "jb_host_secret")
        defaults.set(quality, forKey: "jb_quality")
        defaults.set(appVersion, forKey: "jb_app_version")
        defaults.set(false, forKey: "jb_stop_requested")
        defaults.set("", forKey: "jb_last_error")
        defaults.synchronize()

        call.resolve([
            "ok": true,
            "appGroupId": groupId
        ])
    }

    @objc func openBroadcastPicker(_ call: CAPPluginCall) {
        let mainId = Bundle.main.bundleIdentifier ?? "top.agentsai.jubaodesk"
        let extBundleId = call.getString("extensionBundleId") ?? "\(mainId).BroadcastUpload"

        DispatchQueue.main.async {
            let picker = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 44, height: 44))
            picker.showsMicrophoneButton = false
            picker.preferredExtension = extBundleId

            var triggered = false
            for subview in picker.subviews {
                if let button = subview as? UIButton {
                    button.sendActions(for: .touchUpInside)
                    triggered = true
                    break
                }
            }
            call.resolve(["ok": triggered])
        }
    }

    @objc func stopHost(_ call: CAPPluginCall) {
        let groupId = resolveAppGroupId(call.getString("appGroupId"))
        if let defaults = UserDefaults(suiteName: groupId) {
            defaults.set(true, forKey: "jb_stop_requested")
            defaults.synchronize()
        }
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        CFNotificationCenterPostNotification(center, CFNotificationName(kNotifyStopBroadcast), nil, nil, true)
        call.resolve(["ok": true])
    }
}
