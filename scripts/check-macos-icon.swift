import AppKit

// Inspect the Finder rendition as well as the two Icon Composer previews.
// The system adds transparent padding and a neutral highlight around the tile.
func check(_ name: String, _ bitmap: NSBitmapImageRep) -> Bool {
    let size = bitmap.pixelsWide
    var tile = IndexSet()
    var paper = IndexSet()
    var background = [Int]()
    for y in 0..<bitmap.pixelsHigh {
        for x in 0..<size {
            guard let c = bitmap.colorAt(x: x, y: y)?.usingColorSpace(.sRGB),
                  c.alphaComponent > 0.9 else { continue }
            tile.insert(y)
            if c.redComponent > 0.7 && c.redComponent - c.blueComponent > 0.045 {
                paper.insert(y)
            } else if abs(c.redComponent - c.blueComponent) < 0.02 {
                background.append(Int(c.greenComponent * 255))
            }
        }
    }
    guard let top = tile.first, let bottom = tile.last, !background.isEmpty else {
        print("Icon \(name): no opaque background")
        return false
    }
    let height = (paper.last ?? -1) - (paper.first ?? 0) + 1
    let ratio = 100.0 * Double(height) / Double(bottom - top + 1)
    background.sort()
    let gray = background[background.count / 2]
    print("Icon \(name): \(size)px, paper \(height)/\(bottom-top+1) = \(ratio)%, median gray \(gray)/255")
    return (77...83).contains(ratio) && gray < 100
}

let app = URL(fileURLWithPath: CommandLine.arguments[1])
let icon = NSWorkspace.shared.icon(forFile: app.path)
var bounds = NSRect(x: 0, y: 0, width: 256, height: 256)
guard let image = icon.cgImage(forProposedRect: &bounds, context: nil, hints: nil) else { exit(1) }
var ok = check("Finder", NSBitmapImageRep(cgImage: image))
for path in CommandLine.arguments.dropFirst(2) {
    let url = URL(fileURLWithPath: path)
    guard let bitmap = NSBitmapImageRep(data: try Data(contentsOf: url)) else { exit(1) }
    ok = check(url.lastPathComponent, bitmap) && ok
}
if !ok { exit(1) }
