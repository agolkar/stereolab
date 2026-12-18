// Tutorial texts in English. Same structure as chapters.js; applied when the page language is English.
'use strict';

const CHAPTERS_EN = {
  occhi: {
    title: 'Two eyes: the stereo pair',
    brief: 'Two cameras side by side look at the same scene from two points 60 mm apart. A near object changes position between the two images, a far object stays almost still. This shift is called parallax: it is all the depth information a stereo camera has.',
    how: [
      'Your eyes do the same, about 65 mm from each other. Hold a finger in front of your nose and close one eye at a time: the finger jumps, the background stays still.',
      'Each of the two cameras of this module captures at its own pace, without a common signal. A few milliseconds pass between the two captures, shown in the panel beside the images. With a still scene the delay is irrelevant; with moving objects it produces errors (chapter 8).',
    ],
    steps: [
      'Choose “Alternate and anaglyph”. In the left panel the two images alternate: watch which objects jump the most.',
      'Bring a hand to 30 cm from the cameras, then move it away. The jump shrinks with distance.',
      'Go back to “Side by side”. Click the same detail first in the left image and then in the right one. The app measures the shift in pixels and derives a distance from it: you have just done by hand the work of a stereo camera.',
      'Look at the vertical difference between the two clicks. If it is far from zero, the cameras are misaligned: chapter 3 shows how this is corrected.',
    ],
  },
  calibrazione: {
    title: 'Calibration',
    brief: 'Turning pixels into metres takes three pieces of information: how each lens projects and distorts the image, how one camera is oriented relative to the other, and how far apart they are. Calibration measures them by observing an object of known geometry: a chessboard.',
    how: [
      'The app looks for the inner corners of the chessboard in the two images. Knowing the side of the squares, each view provides dozens of points of known position. With about twenty views from different angles the computation derives the focal length, optical centre and distortion of each lens, plus the rotation and distance between the cameras.',
      'Quality is read from the reprojection error: the average distance, in pixels, between where the corners were seen and where the calibrated model predicts them. Below 0.5 px the result is good.',
      'There is also a short route, the quick alignment: it uses the details of the scene, without a chessboard, and takes a few seconds. It corrects the tilt and rotation between the cameras and assumes ideal lenses looking in exactly the same direction. Shapes come out right, distances remain indicative. Only the chessboard gives reliable distances.',
    ],
    steps: [
      'Prepare the chessboard. Open it on a monitor, a tablet or a laptop with the link in the panel, or print it and fix it to a rigid, flat support.',
      'If the chessboard is on a screen, choose “Highlights protected” under Exposure. A screen is much brighter than the room: in automatic mode it is blown out, the black squares shrink and the corners disappear. Check the “Blown-out areas” reading.',
      'Point the camera at the chessboard, at 40–80 cm. It must be whole, with its white border, in both images: when the app finds it, it draws the corners in colour.',
      'Measure the side of one square with a ruler and enter it in the “Square side” field.',
      'Press “Start collecting” and change the point of view: chessboard near, far, at the borders, in the corners, tilted forwards and sideways. With a fixed screen, move the camera. The app captures by itself when everything is still in a new position.',
      'The green areas show where you have already collected points. Cover the whole image, borders included: that is where lens distortion is measured best.',
      'With at least 15 views press “Compute calibration”. Check that the measured baseline is close to 60 mm: it is the simplest check that the result makes sense.',
    ],
  },
  rettifica: {
    title: 'Rectification and epipolar geometry',
    brief: 'A point seen by the left camera can only lie, in the right image, along one line: the epipolar line. Rectification warps the two images until these lines coincide with the horizontal rows. From then on, looking for a point in the other image means scanning a single row.',
    how: [
      'The ray that leaves the left camera through the chosen pixel contains every possible position of the point, from very near to infinity. Seen from the right camera, that ray is a line. The ticks show where the point would fall if it were at 0.3, 0.5, 1, 2 or 5 metres.',
      'Rectification uses the calibration to rotate the two cameras virtually until they are parallel. The residual vertical error tells how well it succeeded: below 1 px the row search works.',
    ],
    steps: [
      'With “Before” selected, follow a guide line from one image to the other: the same detail sits at different heights.',
      'Click a detail in the left image. Its epipolar line appears on the right: does the detail lie on the line? Read its distance from the nearest tick.',
      'Switch to “After”. The epipolar lines have become horizontal rows and the details sit at the same height.',
      'Change the calibration at the top right (datasheet values, quick alignment, chessboard) and press “Measure the alignment” to compare the vertical error.',
    ],
  },
  disparita: {
    title: 'Disparity',
    brief: 'For each pixel of the left image the algorithm looks, along the same row of the right image, for the most similar point. The shift it finds, in pixels, is the disparity. Warm colours: large disparity, near object. Dark grey: no reliable match.',
    how: [
      'Block matching compares small windows. It is fast and works only where the surface has texture.',
      'Semi-Global Block Matching (SGBM) adds a rule: neighbouring pixels have similar disparities, except at object edges. It fills uniform surfaces better and costs more computation.',
      'SGM on GPU applies the same principle on the graphics processor of the Jetson, with the NVIDIA VPI library. It also assigns a confidence to each pixel: the threshold decides which to keep.',
      'The maximum disparity sets the minimum measurable distance: a nearer object shifts by more than the algorithm searches, and disappears. The dark band on the left border has the same origin: that part of the scene is outside the right image.',
    ],
    steps: [
      'Switch from block matching to SGBM and look at walls and uniform surfaces.',
      'Increase the window: surfaces fill in, edges swell, thin details disappear.',
      'Set the maximum disparity to 32 and bring a hand closer: the hand vanishes from the map. Read the minimum measurable distance in the panel.',
      'Set the uniqueness filter to zero: wrong matches appear in the difficult areas.',
      'Compare the computation time of the three algorithms.',
      'Click a point to read its disparity.',
    ],
  },
  distanza: {
    title: 'Depth and distance measurement',
    brief: 'From disparity to distance takes one division. One click measures the distance of a point, two clicks measure the real length between two points.',
    formula: 'Z = f · B / d',
    formulaNote: 'f: focal length in pixels. B: baseline. d: disparity in pixels.',
    how: [
      'Each click reads the median disparity in a 9 × 9 pixel window and converts it to metres. The distance shown is the straight-line distance between the left camera and the point, as a tape measure would give it. The depth Z is its component along the camera axis.',
      'The theoretical uncertainty assumes a matching error of a quarter of a pixel. The measured noise is the real variation of the reading over the last 20 frames. If it is much larger than the theoretical uncertainty, the point lies on a difficult surface.',
      'With datasheet values or with the quick alignment, distances are indicative, because the convergence between the two cameras remains unknown. The known-distance correction, in the panel, determines it with a single measurement. The chessboard calibration measures everything else.',
    ],
    steps: [
      'Click a textured object at about 1.5 m, measure its distance from the left camera with a tape and compare it with the reading.',
      'If you are using the quick alignment, enter the measured distance in “Known-distance correction” and press “Correct on point 1”. Then check on a second object, at another distance.',
      'Click the two ends of an object: the width of a door, the side of a table. Compare with the tape.',
      'Click a white wall: the app reports that the measurement is missing there. Chapter 4 explains why.',
      'Measure the same object from 1 m and from 3 m and watch how uncertainty and noise grow.',
    ],
  },
  errore: {
    title: 'The error law',
    brief: 'The error of a stereo camera grows with the square of the distance: at twice the distance the error is four times larger. It is the physical limit that decides what a given camera is good for, and it can be measured in ten minutes with a tape measure.',
    formula: 'σZ = Z² · σd / (f · B)',
    formulaNote: 'σZ: depth uncertainty. Z: distance. σd: matching error in pixels. f: focal length in pixels. B: baseline.',
    how: [
      'One pixel of disparity more or less matters little for a near object, which has a large disparity, and a great deal for a far object, which has a disparity of a few pixels. Hence the square.',
      'The curve in the chart is the theoretical prediction for this camera. The dots are your readings. The noise is the variation of the reading over 20 consecutive frames. The offset is the difference between the distance read and the one measured with the tape.',
      'The noise tells how repeatable the measurement is. The offset tells how correct it is, and depends on the calibration: with the quick alignment and no correction it can be large even when the noise is small.',
    ],
    steps: [
      'Choose a textured target: a printed box, a book, a sheet of newspaper. Place it at 0.5 m from the left camera, measuring with the tape.',
      'Click the target, enter the true distance and press “Record reading”.',
      'Repeat at 1, 2, 3 and 5 m. Each reading appears on the chart next to the theoretical curve.',
      'Look at the noise: does it follow the curve? The “Measured matching error” value tells how many tenths of a pixel the algorithm is off on your scene.',
      'Change the algorithm in chapter 4 and repeat two readings: which one is more repeatable?',
      'Download the CSV file to keep the measurements.',
    ],
  },
  nuvola: {
    title: '3D point cloud',
    brief: 'Each pixel with a valid distance becomes a point in space, coloured as in the image. By rotating the cloud you look at the scene from viewpoints the camera never had, and you see at once what was measured well and what was not.',
    formula: ['X = (u − cx) · Z / f', 'Y = (v − cy) · Z / f'],
    formulaNote: '(u, v): pixel position. (cx, cy): optical centre. The camera is at the origin and looks along Z.',
    how: [
      'The top view shows walls and furniture as lines. The arcs mark the distance from the camera, one metre each. Far points fan out along the line of sight: it is the error that grows with the square of the distance, made visible.',
      'The PLY file (Polygon File Format) opens with CloudCompare, MeshLab or Blender.',
    ],
    steps: [
      'Frame a corner of the room. In the top view the two walls should form 90°.',
      'Rotate the cloud by dragging with the mouse; the wheel zooms in and out, dragging with Shift pans. Are flat surfaces flat? Behind each object there is an empty shadow: the camera cannot see there.',
      'Place one object at 1 m and one at 3 m and compare the thickness of the two surfaces in the top view.',
      'Press “Freeze” and download the PLY file.',
    ],
  },
  limiti: {
    title: 'Where stereo fails',
    brief: 'Stereo measures only where it recognises the same point in the two images. Here each pixel without a measurement is coloured by the reason: out of field, no texture, or discarded as ambiguous.',
    how: [
      'Blue: the band on the left border. That part of the scene is outside the right image, and its width is the maximum disparity searched.',
      'Magenta: surfaces with no horizontal texture. The search runs along the rows, so it needs brightness variations from left to right. A white wall has none, and neither does a pattern of horizontal stripes.',
      'Yellow: the texture is there and the measurement was discarded. This happens with repeated patterns, where several positions look alike; at object edges, where the background is visible to one eye only; on glass and glossy surfaces, where the reflection moves differently from the object.',
      'Then there is a limit that the map leaves invisible: time. The two cameras capture a few milliseconds apart. An object moving sideways changes position between the two captures, and that shift adds to the disparity as if it were depth.',
    ],
    steps: [
      'Frame a smooth wall or a white sheet: magenta. Put a newspaper on it: the measurement appears.',
      'Frame a roller shutter, a grille or the mesh back of a chair: yellow, the pattern repeats.',
      'Hold a hand at 30 cm from the camera: a yellow halo appears around the hand, the background hidden from one of the two eyes.',
      'Frame a window or a screen that is switched off: the reflection has a different depth from the glass.',
      'Move your hand sideways, slowly and then quickly, and watch its distance in chapter 5. The calculation in the panel tells how much error to expect.',
      'Press “Find the minimum delay”: the app restarts the cameras until the two captures fall almost together.',
    ],
  },
  applicazioni: {
    title: 'Applications',
    brief: 'Three typical uses of a stereo camera, to try live: stopping a robot in front of an obstacle, giving a distance to each recognised object, measuring an object resting on a plane.',
    how: [
      'Proximity. The app looks at a corridor as wide as the robot and searches for the nearest point. The floor, if visible, is recognised as a plane and ignored: only what rises above it counts. With the inertial sensor connected, distances are measured horizontally and heights along the vertical, even with a tilted camera. Two thresholds: caution and stop.',
      'The alarm sees only what stereo measures. A smooth wall or a pane of glass remain invisible: these are the limits of chapter 8. A real robot pairs stereo with a second sensor.',
      'Objects with distance. A neural network (YOLO) recognises 80 types of object in each image. The depth map adds the distance: median disparity in the central part of the box.',
      'Plane and measures. The app looks for the largest plane in the scene, for example a table or the floor, and colours each point by its height above the plane. One click on an object measures its length, width and height.',
    ],
    steps: [
      'Proximity: walk towards the camera. The state goes from clear to caution and to stop. Adjust the two thresholds and the corridor width.',
      'Proximity: pass beside the corridor, outside the two lines in the top view. The alarm stays off.',
      'Objects: put a chair, a bottle, a cup and a book in the scene, and pose yourself too. Each box carries its distance.',
      'Plane and measures: point the camera at a table, tilted downwards, with a box resting on it. Click the box and compare the three dimensions with the tape.',
      'Plane and measures: read the distance between camera and plane and the tilt. Do they match the real ones?',
    ],
  },
  progetto: {
    title: 'Design your own stereo camera',
    brief: 'Baseline, focal length, pixel size and resolution fix everything: field of view, minimum distance, accuracy at every distance. This calculator sizes a stereo camera starting from a requirement.',
    formula: ['f [pixels] = f [mm] / pixel pitch [mm]', 'Zmin = f · B / dmax', 'σZ = Z² · σd / (f · B)'],
    formulaNote: 'B: baseline. dmax: maximum disparity searched. σd: matching error in pixels.',
    how: [
      'A longer baseline improves accuracy in proportion and pushes the minimum distance away: near objects leave the common field and exceed the maximum disparity.',
      'A longer focal length improves accuracy in proportion and narrows the field of view.',
      'More pixels on the same sensor mean a larger focal length in pixels, hence more accuracy. The computation grows with the cube of the resolution, because the disparity range to explore grows too.',
      'The typical requirement has the form “maximum error at a given distance”. The calculator tells whether the design meets it and which baseline would be needed.',
    ],
    steps: [
      'Start from “This camera” and read the error at 2 m: compare it with the noise you measured in chapter 6.',
      'Set the requirement: 1 cm at 5 m. Which baseline is needed with this lens? And with an 8 mm lens?',
      'Choose “In-orbit inspection”: half-metre baseline, target at 20 m. Read the accuracy and the minimum distance.',
      'Double the horizontal pixels on the same sensor and watch the curve and the field of view.',
      'Find a design that sees from 0.3 m to 10 m with an error below 5 percent. Which trade-off does it take?',
    ],
  },
  neurale: {
    title: 'Geometry and neural networks',
    brief: 'A neural network estimates depth from a single image, like a person looking at a photograph. It sees the shapes of the whole scene, white walls included, and knows nothing about metres. Stereo measures metres and leaves holes. Together they complete each other.',
    formula: 'disparity = a · network + b',
    formulaNote: 'a and b: scale and offset, recomputed for each image on the pixels where stereo has a measurement.',
    how: [
      'The network is Depth Anything V2 Small, 25 million parameters, run on the GPU of the Jetson with TensorRT. Its output is a relative depth: it orders the points from nearest to farthest, without units.',
      'The fusion ties the network output to the stereo measurements with a straight line and obtains a map in metres without holes. The residual between line and measurements tells how well network and geometry agree.',
      'The network fails in ways that geometry rules out: a poster of a corridor looks like a corridor to it, a mirror looks like a room. On a poster, stereo measures a plane.',
      'There are also networks that take the stereo pair and find the matches better than classic algorithms. This version of Stereo Lab does not include one.',
    ],
    steps: [
      'Compare the two maps on a smooth wall: stereo has a hole, the network fills it.',
      'Switch to “Fusion”: the map is complete and in metres. Click a point where stereo measures and compare the two values.',
      'Click a point where stereo has a hole: the fusion proposes a distance. Check it with the tape.',
      'Frame a photograph or a screen showing a deep scene. What does the network see? What does stereo measure?',
      'Open chapter 7 and choose the depth from the fusion: the cloud is dense.',
    ],
  },
  imu: {
    title: 'Inertial sensor',
    brief: 'The camera board carries a 9-axis inertial sensor (Inertial Measurement Unit, IMU): accelerometer, gyroscope and magnetometer. At rest the accelerometer feels gravity, so it knows where down is. With this information alone the point cloud can be levelled.',
    how: [
      'At rest the accelerometer measures 1 g pointing upwards: it is the reaction of the table to gravity. The direction of that vector gives the pitch and roll of the camera.',
      'During a movement the accelerometer also feels the accelerations of the hand and gets it wrong. The gyroscope measures the rotation rate and follows fast movements well, with a slow drift. A complementary filter uses the gyroscope in the short term and the accelerometer in the long term.',
      'Knowing where down is serves three purposes: drawing the horizon in the image, levelling the point cloud so that floors are horizontal and walls vertical, telling an obstacle from a ramp.',
      'The rotation about the vertical remains unknown: gravity is blind to that rotation. It would take the magnetometer, switched off here, or the comparison between successive images.',
    ],
    steps: [
      'Tilt the camera forwards and sideways: pitch and roll follow the movement, and the horizon line stays fixed on the scene.',
      'Frame a room with the camera tilted. In the plan seen from above, without alignment, the walls are thick and crooked. Turn on “Align the plan to gravity”: they become sharp lines.',
      'Shake the camera slightly: the acceleration moves away from 1 g and the state changes to “moving”. The orientation stays stable thanks to the gyroscope.',
      'If the horizon looks crooked with the camera level, run the axis calibration in the panel: two poses, ten seconds.',
    ],
  },
  demo: { title: 'Full demo', tag: 'every function, configurable' },
};

if (LANG === 'en') for (const ch of CHAPTERS) Object.assign(ch, CHAPTERS_EN[ch.id] || {});
