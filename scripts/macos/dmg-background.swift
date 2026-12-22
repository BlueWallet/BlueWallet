import AppKit

guard CommandLine.arguments.count == 3 else {
    fatalError("Expected output path and wallet artwork directory")
}

// Match the background dimensions to the Finder window's coordinate space.
let size = NSSize(width: 640, height: 400)
let image = NSImage(size: size)
image.lockFocus()
NSColor.white.setFill()
NSBezierPath(rect: NSRect(origin: .zero, size: size)).fill()

// Draw a faded mock of WalletsCarousel's vertical list, using its gradients,
// card artwork, and label/balance/latest-transaction hierarchy.
func color(_ hex: UInt32) -> NSColor {
    NSColor(calibratedRed: CGFloat((hex >> 16) & 0xff) / 255,
            green: CGFloat((hex >> 8) & 0xff) / 255,
            blue: CGFloat(hex & 0xff) / 255, alpha: 1)
}

let ink = color(0x0C2550)
let secondary = color(0x526582)
let blue = color(0x007AFF)
let artworkDirectory = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)

func drawText(_ text: String, at point: NSPoint, size: CGFloat, weight: NSFont.Weight, color: NSColor) {
    (text as NSString).draw(at: point, withAttributes: [
        .font: NSFont.systemFont(ofSize: size, weight: weight),
        .foregroundColor: color
    ])
}

drawText("BlueWallet", at: NSPoint(x: 36, y: 310), size: 38, weight: .bold, color: ink)
drawText("Drag BlueWallet to Applications to install.", at: NSPoint(x: 38, y: 280),
         size: 14, weight: .regular, color: secondary)

func walletCard(y: CGFloat, colors: [NSColor], title: String, balance: String, transaction: String, artwork: String) {
    let rect = NSRect(x: 425, y: y, width: 190, height: 84)
    let card = NSBezierPath(roundedRect: rect, xRadius: 8, yRadius: 8)
    NSGraphicsContext.saveGraphicsState()
    guard let context = NSGraphicsContext.current?.cgContext else {
        NSGraphicsContext.restoreGraphicsState()
        return
    }
    // Fade the whole card as one layer, including its artwork and text.
    context.setAlpha(0.19)
    context.beginTransparencyLayer(auxiliaryInfo: nil)
    card.addClip()
    NSGradient(starting: colors[0], ending: colors[1])?.draw(in: card, angle: -90)
    let artworkURL = artworkDirectory.appendingPathComponent(artwork)
    if let shape = NSImage(contentsOf: artworkURL) {
        shape.draw(in: NSRect(x: rect.maxX - 53, y: rect.minY, width: 53, height: 50))
    }
    let textColor = NSColor.white.withAlphaComponent(0.85)
    func draw(_ text: String, x: CGFloat, y: CGFloat, size: CGFloat, weight: NSFont.Weight) {
        (text as NSString).draw(at: NSPoint(x: x, y: y), withAttributes: [
            .font: NSFont.systemFont(ofSize: size, weight: weight),
            .foregroundColor: textColor
        ])
    }
    draw(title, x: rect.minX + 10, y: rect.minY + 61, size: 12, weight: .regular)
    draw(balance, x: rect.minX + 10, y: rect.minY + 37, size: 22, weight: .bold)
    draw("Latest transaction", x: rect.minX + 10, y: rect.minY + 21, size: 8, weight: .regular)
    draw(transaction, x: rect.minX + 10, y: rect.minY + 8, size: 10, weight: .bold)
    context.endTransparencyLayer()
    NSGraphicsContext.restoreGraphicsState()
}

walletCard(y: 208, colors: [color(0x007AFF), color(0x0040FF)], title: "Everyday", balance: "0.0248 BTC", transaction: "2 hours ago", artwork: "btc-shape.png")
walletCard(y: 116, colors: [color(0xF1AA07), color(0xFD7E37)], title: "Lightning", balance: "125,400 sats", transaction: "Yesterday", artwork: "lnd-shape.png")
walletCard(y: 24, colors: [color(0x6CD9FC), color(0x44BEE5)], title: "Savings", balance: "0.152 BTC", transaction: "3 days ago", artwork: "btc-shape.png")

let arrow = NSBezierPath()
arrow.lineWidth = 4
arrow.lineCapStyle = .round
arrow.lineJoinStyle = .round
arrow.move(to: NSPoint(x: 168, y: 202))
arrow.line(to: NSPoint(x: 215, y: 202))
arrow.move(to: NSPoint(x: 204, y: 213))
arrow.line(to: NSPoint(x: 215, y: 202))
arrow.line(to: NSPoint(x: 204, y: 191))
blue.setStroke()
arrow.stroke()

image.unlockFocus()

guard let tiff = image.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let png = bitmap.representation(using: .png, properties: [:]) else {
    fatalError("Could not create DMG background")
}
try png.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
