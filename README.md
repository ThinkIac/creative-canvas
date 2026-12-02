# Creative Canvas

Thinkiac’s editor for images, posts, icons, Stories, and Reels. Combine text, shapes, icons, images, video, and audio in layers. Animated projects support tracks, playback, and keyframes.

## Create or import a project

1. Open **Creative Canvas** in Thinkiac. Use **Search** to find a saved project.
2. Select the **+** card to open **New** or **Import**. Choose **New** for a preset or custom canvas, or **Import** to open a Creative Canvas JSON file.
3. Use **Add → Text** to add your first layer. Open **Settings** to edit its text, typography, color, or alignment.
4. Use **Layers** to select or reorder elements. The **×** button asks for confirmation before deleting a layer.
5. Select **Animate** to add a timeline. Select a track and use **Time**, **Animation**, or **Keyframes**. Preview with **Play**, then choose **Export** to generate a file.

## Vertical video

When the first video is added to an empty project, the canvas adopts the video's aspect ratio. For an existing project, select the clip and use **Settings → Resize canvas to video**. To keep the canvas size, choose **Show entire video** or **Fill canvas (crop)**.

| Feature | Options |
| --- | --- |
| Canvas formats | Icon, square post, portrait post, Story/Reels, thumbnail, and custom size |
| Layers | Text, shapes, icons, images, video, audio, and 3D Maker models when integrated |
| Export formats | PNG, WebP, SVG, MP4, WebM, GIF, and ZIP |
| Brand Kit | Project palette, text styles, and logo, under **Add** |

## Development

Creative Canvas runs within the Thinkiac/Lógos runtime. Run tests from this directory.

```sh
npm test
```

Browser tests use Puppeteer, Chromium, and a local HTTP server. Video and GIF exports use FFmpeg. See [AGENT.md](AGENT.md) for the document contract and agent tools.

### Layer extension data

A layer may contain `extensions`, an object keyed by package identifier. Each value is a JSON object owned by that package. The editor preserves up to 16 entries, each limited to 100,000 serialized characters; invalid entries are ignored. Extension data is opaque and is never executed by Creative Canvas. Packages remain responsible for validating their own data and supplying their editor and renderer.
