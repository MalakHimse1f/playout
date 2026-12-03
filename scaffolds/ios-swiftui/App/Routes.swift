import SwiftUI

// BUILDER: this file is the one place that connects wireframe routes and the fixture to the app.

/// The app's root, for normal launches ("/") and demo routes alike.
/// Register every wireframe route here: return the whole app chrome (tabs, navigation stack,
/// sheet) already showing that moment, never a bare screen.
struct RootView: View {
    let route: URLComponents

    var body: some View {
        switch route.path {
        default: PlaceholderScreen(route: route)
        }
    }
}

extension AppData {
    /// `App/Resources/fixture.json`, adjusted for the route's query items.
    static func demo(for route: URLComponents) -> AppData {
        do {
            let url = Bundle.main.url(forResource: "fixture", withExtension: "json")!
            let data = try JSONDecoder().decode(AppData.self, from: Data(contentsOf: url))
            // BUILDER: change `data` here for moments such as `?state=empty`.
            return data
        } catch {
            fatalError("fixture.json does not decode into AppData: \(error)")
        }
    }
}
