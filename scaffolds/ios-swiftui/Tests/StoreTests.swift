import Foundation
import Testing
@testable import AppModule

struct StoreTests {
    private let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)

    @Test func savesAndReloads() {
        let file = folder.appending(path: "data.json")
        let store = Store(file: file)
        store.update { _ in }
        #expect(Store(file: file).data == store.data)
        #expect(FileManager.default.fileExists(atPath: file.path))
    }

    @Test func keepsAnUnreadableFile() throws {
        let file = folder.appending(path: "data.json")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data("not json".utf8).write(to: file)
        Store(file: file).update { _ in }
        #expect(try FileManager.default.contentsOfDirectory(atPath: folder.path).count == 2)
    }
}
