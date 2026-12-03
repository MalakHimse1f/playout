import Foundation
import Observation
import OSLog

@Observable
final class Store {
    private(set) var data: AppData
    private let file: URL?
    private let launch: Launch
    var today: Date { launch.today }

    /// Demo mode keeps the fixture in memory and never touches the stored file.
    convenience init(launch: Launch) {
        if launch.isDemo {
            self.init(data: .demo(for: launch.route), file: nil, launch: launch)
        } else {
            self.init(file: .applicationSupportDirectory.appending(path: "data.json"), launch: launch)
        }
    }

    convenience init(file: URL, launch: Launch = Launch(arguments: [])) {
        var data = AppData()
        if FileManager.default.fileExists(atPath: file.path) {
            do {
                data = try JSONDecoder().decode(AppData.self, from: Data(contentsOf: file))
            } catch {
                // Set the unreadable file aside, or the next save would destroy it.
                let aside = file.appendingPathExtension("unreadable-\(Int(Date.now.timeIntervalSince1970))")
                try? FileManager.default.moveItem(at: file, to: aside)
                Logger().error("Could not read stored data: \(error)")
            }
        }
        self.init(data: data, file: file, launch: launch)
    }

    init(data: AppData, file: URL?, launch: Launch) {
        self.data = data
        self.file = file
        self.launch = launch
    }

    /// The only way to change data. Saves after every change.
    func update(_ change: (inout AppData) -> Void) {
        change(&data)
        guard let file else { return }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(data).write(to: file, options: .atomic)
        } catch {
            Logger().error("Could not save data: \(error)")
        }
    }
}
