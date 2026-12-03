import Foundation

/// The launch contract: `-demo 1 -route "/path?name=value" -today 2026-12-03`.
struct Launch {
    let isDemo: Bool
    let route: URLComponents
    private let fixedToday: Date?
    var today: Date { fixedToday ?? .now }

    init(arguments: [String] = ProcessInfo.processInfo.arguments) {
        func value(after flag: String) -> String? {
            guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else { return nil }
            return arguments[index + 1]
        }
        isDemo = value(after: "-demo") == "1"
        route = value(after: "-route").flatMap { URLComponents(string: $0) } ?? URLComponents(string: "/")!
        fixedToday = value(after: "-today").flatMap { Self.day($0) }
    }

    /// Noon local time on a `yyyy-MM-dd` day, so day arithmetic survives clock changes.
    static func day(_ text: String) -> Date? {
        let parts = text.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return Calendar(identifier: .gregorian)
            .date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }
}

extension URLComponents {
    func query(_ name: String) -> String? {
        queryItems?.first { $0.name == name }?.value
    }
}
