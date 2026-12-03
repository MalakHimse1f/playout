import SwiftUI

struct PlaceholderScreen: View {
    let route: URLComponents
    @Environment(Store.self) private var store

    var body: some View {
        NavigationStack {
            ContentUnavailableView {
                Label("Scaffold", systemImage: "square.dashed")
            } description: {
                Text(route.string ?? "/")
                    .accessibilityIdentifier("placeholder-route")
                Text(store.today, format: .dateTime.year().month().day())
                    .accessibilityIdentifier("placeholder-today")
            }
        }
    }
}
