import UIKit

// UIKit state is owned by the main thread; React Native owns the event emitter.
@objc(MenuActionsController)
final class MenuActionsController: NSObject {
    struct RecentItem: Decodable {
        let id: String
        let title: String
        let kind: String
    }

    @objc static let shared = MenuActionsController()
    private(set) var availableActions = Set<String>()
    private(set) var actionStates = [String: ActionState]()
    private(set) var menuTitles = [String: String]()
    private(set) var recentItems = [RecentItem]()

    struct ActionState: Decodable, Equatable {
        let disabled: Bool?
        let checked: Bool?
    }

    @objc func setAvailableActions(_ actions: [String]) {
        let updated = Set(actions)
        guard updated != availableActions else { return }
        availableActions = updated
        UIMenuSystem.main.setNeedsRebuild()
    }

    @objc func setActionStates(_ statesJSON: String) {
        guard let data = statesJSON.data(using: .utf8),
              let updated = try? JSONDecoder().decode([String: ActionState].self, from: data),
              updated != actionStates else { return }
        actionStates = updated
        UIMenuSystem.main.setNeedsRebuild()
    }

    @objc func setMenuTitles(_ titlesJSON: String) {
        guard let data = titlesJSON.data(using: .utf8),
              let updated = try? JSONDecoder().decode([String: String].self, from: data),
              updated != menuTitles else { return }
        menuTitles = updated
        UIMenuSystem.main.setNeedsRebuild()
    }

    func title(for action: String, fallback: String) -> String {
        menuTitles[action] ?? fallback
    }

    @objc func presentShare(urlString: String, message: String, title: String, completion: @escaping (Bool) -> Void) {
        guard let url = URL(string: urlString), ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host != nil,
              let rootViewController = UIApplication.shared.connectedScenes
                .compactMap({ $0 as? UIWindowScene })
                .flatMap(\.windows)
                .first(where: \.isKeyWindow)?
                .rootViewController else { completion(false); return }

        let configuration = UIActivityItemsConfiguration(objects: [url as NSURL, message as NSString])
        let activityViewController = UIActivityViewController(activityItemsConfiguration: configuration)
        activityViewController.title = title

        var presenter = rootViewController
        while let presented = presenter.presentedViewController {
            presenter = presented
        }
        guard !(presenter is UIActivityViewController), presenter.viewIfLoaded?.window != nil, !presenter.isBeingDismissed else { completion(false); return }
        if let popover = activityViewController.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }
        var completed = false
        func finish(_ success: Bool) {
            guard !completed else { return }
            completed = true
            completion(success)
        }
        presenter.present(activityViewController, animated: true) { finish(true) }
        // UIKit does not call the presentation completion if it rejects the request.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            finish(presenter.presentedViewController === activityViewController)
        }
    }

    @objc func setRecentItems(_ itemsJSON: String) {
        guard let data = itemsJSON.data(using: .utf8),
              let updated = try? JSONDecoder().decode([RecentItem].self, from: data) else { return }
        guard updated.map(\.id) != recentItems.map(\.id) || updated.map(\.title) != recentItems.map(\.title) else { return }
        recentItems = updated
        UIMenuSystem.main.setNeedsRebuild()
    }

    func perform(_ action: String) {
        let isRecentItem = action.hasPrefix("openRecent:") && recentItems.contains { "openRecent:\($0.id)" == action }
        guard (availableActions.contains(action) || isRecentItem), actionStates[action]?.disabled != true else { return }
        NotificationCenter.default.post(
            name: Notification.Name("BlueWalletMenuAction"), object: self,
            userInfo: ["action": action]
        )
    }
}
