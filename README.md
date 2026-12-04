# Creative Canvas

Thinkiac’s editor for images, posts, icons, Stories, and Reels. Combine text, shapes, icons, images, video, and audio in layers. Animated projects support tracks, playback, and keyframes.

## Create or import a project

1. Open **Creative Canvas** in Thinkiac. Use **Search** to find a saved project.
2. Select the **+** card to open **New** or **Import**. Choose **New** for a preset or custom canvas, or **Import** to open a Creative Canvas JSON file.
3. Use **Add → Text** to add your first layer. Open **Settings** to edit its text, typography, color, or alignment.
4. Use **Layers** to select or reorder elements. The **×** button asks for confirmation before deleting a layer.
5. Select **Animate** to add a timeline. Select a track and open **Settings** to edit **Time**, **Animation**, or **Keyframes**. Preview with **Play**, then choose **Export** to generate a file.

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

### Embedded layer editors

A Thinkiac package can declare one editor in its `package.json`:

```json
{
  "manifest": {
    "creativeCanvasLayerEditor": {
      "protocol": "thinkiac.creative-canvas.layer-editor/v1",
      "label": "Example scene",
      "route": "api/layer-editor"
    }
  }
}
```

Serve the editor as HTML at that package's GET route. Creative Canvas discovers
installed manifests through `GET /creative-canvas/api/layer-editors` and opens
the editor in a sandboxed iframe. The editor appears under **Add** and, for
layers it owns, under **Settings**. Bundle dependencies into the editor page
and avoid relying on shared origin storage or cookies inside the iframe.

Each message contains `protocol: "thinkiac.creative-canvas.layer-editor/v1"`.
The iframe sends `{ type: "ready" }` once its listener is installed. The host
replies with `{ type: "init", data, width, height, theme }`. `data` is the
package's saved extension object when reopening a layer and is absent for a
new layer. The host sends `{ type: "theme", theme }` when the theme changes.
The iframe sends `{ type: "apply", data, image }` to save, with a JSON object
and a PNG data URL up to 4,000,000 characters. It can also report startup
failure with `{ type: "error", message }`.

Creative Canvas checks the sending iframe and stores the data under the
package directory name in `layer.extensions`. It uses the PNG for the
stage, timeline, and exports. Editing replaces the PNG and the package's data
while preserving the layer ID, timing, transforms, and other extensions.

With the `canvas-threejs` package installed, use **Add → Three.js Scene**.
Create multiple independently editable objects in one camera view, or add
multiple scenes as separate Canvas layers.
