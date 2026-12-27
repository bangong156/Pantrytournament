import UIKit
import Capacitor

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        // UIKit instantiates Main.storyboard and attaches it to this scene.
        sceneOpen(connectionOptions.urlContexts)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        sceneOpen(URLContexts)
    }

    private func sceneOpen(_ contexts: Set<UIOpenURLContext>) {
        guard let url = contexts.first?.url, url.scheme == "giaipantry", url.host == "open" else { return }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        UIApplication.shared.isIdleTimerDisabled = false
    }
}

final class CourtViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CourtDisplayPlugin())
    }
}

// Only keep the display awake while scoring or showing a live video.
@objc(CourtDisplayPlugin)
final class CourtDisplayPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "CourtDisplayPlugin"
    let jsName = "CourtDisplay"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setActive", returnType: CAPPluginReturnPromise)
    ]

    @objc func setActive(_ call: CAPPluginCall) {
        let active = call.getBool("active") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = active && UIApplication.shared.applicationState == .active
            #if DEBUG && targetEnvironment(simulator)
            // The launch check succeeds only after the bundled JS calls into Swift.
            if ProcessInfo.processInfo.arguments.contains("-GPVerifyLaunch") {
                let ready = FileManager.default.temporaryDirectory.appendingPathComponent("gp-bridge-ready")
                try? Data("ready".utf8).write(to: ready, options: .atomic)
            }
            #endif
            call.resolve()
        }
    }
}
