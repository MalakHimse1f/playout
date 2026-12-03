import SwiftUI

@main
struct MainApp: App {
    private let launch: Launch
    @State private var store: Store

    init() {
        let launch = Launch()
        self.launch = launch
        _store = State(initialValue: Store(launch: launch))
    }

    var body: some Scene {
        WindowGroup {
            RootView(route: launch.route)
                .environment(store)
        }
    }
}
