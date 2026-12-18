# Stereo Lab

A hands-on tutorial on stereo cameras, served as a web page by a Jetson Orin Nano fitted with the Waveshare IMX219-83
stereo camera. Each chapter pairs a short explanation with the live images of the two cameras and an experiment to do
on the bench or in the field. The interface is available in Italian and English.

Versione italiana di questo documento: [README.it.md](README.it.md).

## Chapters

| No. | Chapter | What you try |
|-----|---------|--------------|
| 1 | Two eyes: the stereo pair | the two images, disparity measured by hand, the anaglyph |
| 2 | Calibration | datasheet values, quick alignment, chessboard |
| 3 | Rectification and epipolar geometry | epipolar lines before and after rectification |
| 4 | Disparity | block matching, SGBM, SGM on GPU, with their parameters |
| 5 | Depth and distance measurement | distance of a point, length between two points, known-distance correction |
| 6 | The error law | tape-measure experiment: noise and offset against the theoretical curve, CSV file |
| 7 | 3D point cloud | live cloud, top view, alignment to gravity, PLY file |
| 8 | Where stereo fails | map of the reasons for missing measurements, delay between captures, motion error |
| 9 | Applications | proximity alarm with top view, objects with distance, supporting plane and object measurement |
| 10 | Design your own stereo camera | calculator: baseline, focal length, pixels, error requirement at a distance |
| 11 | Geometry and neural networks | depth from a single image and fusion with stereo into a dense map in metres |
| 12 | Inertial sensor | live pitch and roll, horizon in the image, levelled plan, axis calibration |
| ▸ | Full demo | two or four tiles of your choice, overlays, every parameter, full-screen presentation |

## Requirements

- Jetson Orin Nano with JetPack 7. Developed on a Jetson Orin Nano Super developer kit with JetPack 7.2.2,
  Python 3.12, OpenCV 4.8, VPI 4.1 and TensorRT 11.4.
- Waveshare IMX219-83 stereo camera on the two CSI connectors, with the `imx219-dual` overlay enabled.
- Python modules: GStreamer bindings (PyGObject), OpenCV, numpy, scipy, VPI, TensorRT and smbus2. The Jetson used
  for development had all of them; on a fresh system check numpy, scipy and smbus2.
- The 3D viewer and the charts use no external libraries, so the page works without Internet access.
- Chapter 11 needs `tools/install-neural.sh` once: it downloads the Depth Anything V2 Small network and builds its
  TensorRT engine in `models/`.
- Chapter 12 needs the inertial sensor of the camera board wired to the 40-pin header: SDA to pin 3, SCL to pin 5.

## Start

    ./stereo-lab.sh start      # then open the address it prints, port 8090
    ./stereo-lab.sh stop | restart | status | log

The sensors start when a page is open and go back to standby 25 seconds after the last one is closed.
Only one program at a time can use the two cameras.

## Languages

The page starts in the language of the browser, Italian or English. The switch is at the bottom of the chapter list,
and the choice is remembered by the browser. `?lang=en` or `?lang=it` in the address forces a language.

Italian is the language of the source code: interface texts pass through `T('testo in italiano')` and the English
version lives in `static/lang-en.js`, keyed by the Italian text. Lesson texts are in `static/chapters.js` (Italian) and
`static/chapters.en.js` (English). Messages produced by the server carry both languages, so two people can use the same
Jetson in different languages. The few captions drawn inside the images follow the language of the page opened last.

## The three calibrations

The "Calibration in use" menu chooses among three levels. The files are in `data/`.

1. **Datasheet values.** Focal length 2.6 mm, 1.12 µm pixels, 60 mm baseline, ideal lenses and parallel cameras. It
   shows what happens without calibration: on the unit used for development the same detail sits 26 pixels lower in
   one of the two images.
2. **Quick alignment** (`calib_quick.json`). It uses the details of the scene, without a chessboard. It estimates four
   quantities of the right camera relative to the left one: tilt, rotation about the optical axis, ratio of the focal
   lengths and vertical shift of the optical centre. It brings the vertical error below half a pixel. It leaves the
   convergence between the two cameras unknown, so distances are indicative until you apply the **known-distance
   correction** of chapter 5: a single distance measured with a tape.
3. **Chessboard** (`calib_chess.json`). Full calibration of lenses and geometry: the only one that gives reliable
   distances over the whole field. The `/target` page shows the chessboard on screen or to print.
   With the chessboard on a screen choose the exposure "Highlights protected": a screen is much brighter than the
   room, in automatic mode it is blown out and the corners disappear. While collection is on and the chessboard is not
   found, the last pair of images is kept in `data/diag_left.jpg` and `data/diag_right.jpg`.

## Full demo

The last entry of the index gathers every function in one page, meant for the demonstration.

- Each tile has a menu: camera, anaglyph, disparity, depth, depth with the network, reasons for missing measurements,
  obstacles, top view, heights above the plane, 3D cloud, 3D plan.
- Four ready scenarios: Robot, Measure, 3D, Networks. Every choice is remembered by the browser.
- Overlays: objects with distance, measurement with one or two clicks, proximity alarm, horizon, levelled cloud.
- "Show or hide the controls" leaves only the tiles, "Full screen" also removes the browser frame.
- With everything on, the Jetson processes about 5 images per second. For a smooth demonstration turn on only what
  the scenario needs.

## Neural networks

- **Objects** (chapter 9). Stereo Lab loads a YOLO detection engine for TensorRT from `models/yolo26n_fp32.engine`, or
  from the path given in `STEREOLAB_YOLO_ENGINE`. It expects one image input and an output of 84 × 8400 values: 4 box
  values and 80 COCO class scores for each of 8400 candidates. Stereo Lab does the non-maximum suppression itself. The
  repository ships no model: use an engine built on your own Jetson. Measured time with YOLO26n: about 16 ms per image.
- **Depth from a single image** (chapter 11). Depth Anything V2 Small, Apache-2.0 licence, downloaded by
  `tools/install-neural.sh` from `huggingface.co/onnx-community/depth-anything-v2-small` (99 MB). 32-bit TensorRT
  engine, 518 × 392 input. Measured time: about 75 ms per image.
- **Fusion.** The stereo disparity is tied to the network output with a straight line, `disparity = a · network + b`,
  recomputed for each image. The result is a map without holes, in metres.
- A network that searches the matches between the two images (neural stereo) is not included.
- The first use of a network freezes the images for a few seconds: the engine is being loaded on the GPU.

## Inertial sensor

The ICM20948 sensor of the camera board answers on I2C bus 7 at address 0x68. Stereo Lab uses the accelerometer and the
gyroscope and derives the direction of the vertical in the camera frame.

- The sensor is read only while a page uses it, about 50 times per second: chapter 12, the proximity alarm, and the
  horizon or gravity alignment options. With no page using it, nothing travels on the bus.
- With the sensor active, the proximity alarm and the top view work in a levelled frame: distances are horizontal and
  heights vertical even with a tilted camera. The switch is "Level with the inertial sensor".
- Orientation of the chip relative to the camera: x and y axes opposite to those of the image, z axis along the
  optical axis. To check it: `python3 tools/vertical_check.py`, with Stereo Lab running, chapter 12 open in a browser and the
  camera held still in front of doors, cabinets or wall edges. The script derives the vertical from the edges of the scene and compares it
  with the one given by the sensor.
- If the two verticals differ, chapter 12 offers a two-pose calibration, saved in `data/imu_axes.json`.
- To leave the sensor out entirely: `STEREOLAB_IMU=off ./stereo-lab.sh restart`.
- `tools/imu_bus_test.py` reads the sensor continuously and logs errors and read times, to check the wiring.

## Timings measured on the development Jetson (820 × 616 pixels)

| Algorithm | Computation time | Images per second in the page |
|-----------|------------------|-------------------------------|
| Block matching (CPU) | about 40 ms | 12 |
| SGBM (CPU) | about 80–90 ms | 9 |
| SGBM at half resolution (CPU) | about 15 ms | 15 |
| SGM on GPU (VPI, CUDA) | about 30–35 ms | 12 |

| Additional function | Time per image |
|---------------------|----------------|
| Object recognition (YOLO26n, GPU) | about 16 ms |
| Depth from a single image (Depth Anything V2 Small, GPU) | about 75 ms |
| Every function together, six views open | about 240 ms, that is 4–5 images per second |

## Network and access

The page has no password: whoever reaches the port sees the camera images. For this reason `stereo-lab.sh` listens
only on the Tailscale address of the Jetson, if Tailscale is installed, and on 127.0.0.1. Without Tailscale it listens
on every interface. For a demonstration on a local network:

    HOST=0.0.0.0 ./stereo-lab.sh restart

## Local settings

`data/local.env`, if present, is read by `stereo-lab.sh` and stays out of the repository. Values given on the command
line take precedence.

    HOST=0.0.0.0                                  # listening addresses, comma separated
    PORT=8090
    STEREOLAB_IMU=off                             # leave the inertial sensor out
    STEREOLAB_YOLO_ENGINE=/path/to/yolo.engine    # YOLO engine kept elsewhere
    BUSY_PROCESS='other-camera-server.py'         # refuse to start while this program holds the cameras
    BUSY_HINT='how to stop it'

## Trying it without cameras

    python3 run.py --host 127.0.0.1 --port 8091 --data /tmp/trial --replay FOLDER

`FOLDER` contains `left.jpg` and `right.jpg`: the pair is repeated in place of the cameras. It serves to try the page
on another computer or while the cameras are busy. In this mode GStreamer is not needed.

## Files

- `stereolab/camera.py`: capture of the two cameras in one GStreamer pipeline and pairing of the images by capture time.
- `stereolab/calib.py`: datasheet values, quick alignment, chessboard calibration, rectification, epipolar lines.
- `stereolab/depth.py`: block matching, SGBM, SGM on GPU, point measurement, point cloud, PLY file.
- `stereolab/server.py`: web server, view streams, live status, commands.
- `stereolab/apps.py`: reasons for missing measurements, proximity alarm, top view, supporting plane, heights, object measurement.
- `stereolab/neural.py`: TensorRT engines, object recognition, depth from a single image, fusion with stereo.
- `stereolab/imu.py`: reading of the inertial sensor, complementary filter, axis calibration.
- `stereolab/extra.py`: connects the functions of chapters 6, 8, 9, 11 and 12 to the server; each one works only while a page uses it.
- `stereolab/i18n.py`: server messages in the two languages.
- `static/`: page (`app.js` for chapters 1–5 and 7, `extra.js` for the others and the demo), language (`i18n.js`,
  `lang-en.js`), lesson texts (`chapters.js`, `chapters.en.js`), 3D viewer (`cloud.js`), chessboard (`target.html`).
- `tools/`: `install-neural.sh`, `vertical_check.py`, `imu_bus_test.py`.
- `models/`: neural networks. `data/`: configuration, calibrations, readings of chapter 6. Both stay out of the
  repository. Deleting `data/` takes everything back to datasheet values.

## Status and known limits

- Developed and tested on a single unit in December 2026. Chapters 6 and 8–12 and the full demo were verified mostly
  on recorded stereo pairs, with the networks and the inertial sensor running on the Jetson.
- The chessboard calibration was verified on synthetic views (reprojection error 0.22 px). The object measurement was
  verified on a synthetic scene.
- The two sensors have no common synchronisation signal. The delay between the two captures is fixed at every start,
  between 0 and 17 ms, and is shown at the top of the page. With moving objects it produces depth errors.
- With a 60 mm baseline and this resolution the theoretical uncertainty is about 3 cm at 2 m and 17 cm at 5 m.
- Fixed working resolution: 820 × 616 pixels, from the 1640 × 1232 mode of the sensor (full field of view).
- The proximity alarm sees only what stereo measures: smooth walls, glass and glossy surfaces remain invisible. It is
  a demonstration, and a real robot pairs stereo with a second sensor.
- The object measurement needs a clearly visible supporting plane, at least 15 percent of the points of the scene.
- Browsers keep few connections open to the same site: the demo uses at most four image streams.
- Comments in the source code are in Italian.

## How this was made

Code and texts were generated with Claude (Fable 5.2) in December 2026, in a conversation directed by Alessandro Golkar,
who set the goals, wired and operated the hardware, and tried the result on his bench.
