import Foundation
import Testing
@testable import AppModule

struct LaunchTests {
    @Test func readsTheLaunchArguments() {
        let launch = Launch(arguments: ["app", "-demo", "1", "-route", "/some/path?state=empty", "-today", "2026-12-03"])
        #expect(launch.isDemo)
        #expect(launch.route.path == "/some/path")
        #expect(launch.route.query("state") == "empty")
        let day = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: launch.today)
        #expect(day.year == 2026 && day.month == 12 && day.day == 3)
    }

    @Test func defaultsToANormalLaunch() {
        let launch = Launch(arguments: ["app", "-route"])
        #expect(!launch.isDemo)
        #expect(launch.route.path == "/")
        #expect(abs(launch.today.timeIntervalSinceNow) < 5)
    }

    @Test func fixtureDecodes() {
        _ = AppData.demo(for: Launch(arguments: []).route)
    }
}
