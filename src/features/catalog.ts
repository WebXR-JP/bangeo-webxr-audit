/**
 * WebXRの機能の一覧と、その説明。
 * レポートでは、プロジェクトが使っている機能にこの説明と動く図を添えて見せる。
 *
 * 説明はWebXRの仕様とThree.jsの挙動に沿って書き、端末ごとの対応状況には触れない
 * （対応状況は変わりやすく、一次情報と確認日なしには書けないため）。
 */
import { l } from "../core/i18n.js";
import type { L10n } from "../core/types.js";

export type FeatureGroup = "mode" | "space" | "input" | "world" | "display" | "render";

export interface FeatureInfo {
	id: string;
	group: FeatureGroup;
	/** コードに書く名前 */
	code: string;
	/** React Three Fiberでコードに書く名前。なければ code と同じ。 */
	codeR3F?: string;
	name: L10n;
	/** 結局何なのか */
	summary: L10n;
	/** ユーザーにはどう見え、どう動くか */
	experience: L10n;
	/** Three.jsでどう有効にするか */
	enable: L10n;
	/** React Three Fiber（@react-three/xr v6）での書き方。なければ enable と同じ。 */
	enableR3F?: L10n;
	/** セッション開始時に機能として要求しないと使えないか */
	needsRequest: boolean;
}

export const FEATURE_GROUPS: Array<{ id: FeatureGroup; title: L10n; lead: L10n }> = [
	{
		id: "mode",
		title: l("セッションの種類", "Session modes"),
		lead: l("体験をどこに表示するか。", "Where the experience is shown."),
	},
	{
		id: "space",
		title: l("位置の基準（参照空間）", "Reference spaces"),
		lead: l(
			"3D空間の原点 (0, 0, 0) を現実のどこに置くか。",
			"Where the 3D origin (0, 0, 0) sits in the real world.",
		),
	},
	{
		id: "input",
		title: l("操作の方法", "Input"),
		lead: l("ユーザーが何を使って操作するか。", "What the user operates the experience with."),
	},
	{
		id: "world",
		title: l("現実空間の理解", "Understanding the real world"),
		lead: l(
			"部屋の形や面を知り、現実に合わせて3Dを置く。",
			"Knowing the room so that 3D content fits the real world.",
		),
	},
	{
		id: "display",
		title: l("表示", "Display"),
		lead: l("3D以外の要素をどう重ねるか。", "How non-3D content is layered in."),
	},
	{
		id: "render",
		title: l("描画の設定", "Rendering settings"),
		lead: l("見た目と負荷を左右する設定。", "Settings that trade looks against load."),
	},
];

export const FEATURES: FeatureInfo[] = [
	{
		id: "immersive-vr",
		group: "mode",
		code: "immersive-vr",
		name: l("没入型VR", "Immersive VR"),
		summary: l(
			"視界のすべてを仮想空間に置き換えるモードです。",
			"The mode that replaces the entire field of view with a virtual world.",
		),
		experience: l(
			"ヘッドセットをかぶると現実は見えなくなり、頭を動かした方向の仮想空間が見えます。",
			"With the headset on, the real world disappears and the user sees the virtual world in whichever direction they turn.",
		),
		enable: l("VRButton.createButton(renderer)", "VRButton.createButton(renderer)"),
		enableR3F: l(
			"<button onClick={() => store.enterVR()}>",
			"<button onClick={() => store.enterVR()}>",
		),
		needsRequest: false,
	},
	{
		id: "immersive-ar",
		group: "mode",
		code: "immersive-ar",
		name: l("没入型AR（パススルー）", "Immersive AR (passthrough)"),
		summary: l(
			"現実の風景の上に3Dを重ねて表示するモードです。",
			"The mode that draws 3D content on top of the real surroundings.",
		),
		experience: l(
			"自分の部屋が見えたまま、そこに仮想の物体が置かれて見えます。背景を塗りつぶすと現実は見えなくなります。",
			"The user keeps seeing their own room with virtual objects placed in it. Filling the background hides the real world.",
		),
		enable: l("ARButton.createButton(renderer)", "ARButton.createButton(renderer)"),
		enableR3F: l(
			"<button onClick={() => store.enterAR()}>",
			"<button onClick={() => store.enterAR()}>",
		),
		needsRequest: false,
	},
	{
		id: "inline",
		group: "mode",
		code: "inline",
		name: l("インライン", "Inline"),
		summary: l(
			"没入せず、ウェブページの中に3Dを表示するモードです。",
			"The mode that shows 3D inside the web page without immersion.",
		),
		experience: l(
			"ページの一部として3Dが表示されます。ヘッドセットに入る前の表示や、対応していない端末での表示にあたります。",
			"The 3D view is part of the page. This is what users see before entering the headset, or on devices without immersive support.",
		),
		enable: l('navigator.xr.requestSession("inline")', 'navigator.xr.requestSession("inline")'),
		enableR3F: l('store.enterXR("inline")', 'store.enterXR("inline")'),
		needsRequest: false,
	},
	{
		id: "local-floor",
		group: "space",
		code: "local-floor",
		name: l("床を基準にする", "Floor-level origin"),
		summary: l(
			"足元の床を高さ0とする基準です。Three.jsの既定です。",
			"The origin sits on the floor under the user. This is the Three.js default.",
		),
		experience: l(
			"立った姿勢の体験向けです。y = 0 に置いた床が現実の床と重なり、ユーザーの身長どおりの目線になります。",
			"Made for standing experiences. A floor placed at y = 0 lines up with the real floor, and the eye height matches the user's.",
		),
		enable: l(
			'既定で使われます。自分で requestSession を呼ぶ場合は optionalFeatures に "local-floor" が必要です。',
			'Used by default. A manual requestSession call needs "local-floor" in optionalFeatures.',
		),
		enableR3F: l(
			"@react-three/xr の既定です。必須の機能として自動で要求されます。",
			"The @react-three/xr default. It is requested automatically as a required feature.",
		),
		needsRequest: true,
	},
	{
		id: "local",
		group: "space",
		code: "local",
		name: l("開始時の視点を基準にする", "Origin at the starting viewpoint"),
		summary: l(
			"セッションを始めた瞬間の頭の位置を原点とする基準です。",
			"The origin is where the user's head was when the session started.",
		),
		experience: l(
			"座ったまま、その場で見回す体験向けです。床の高さは分からないので、物は目線を基準に置きます。",
			"Made for seated, look-around experiences. The floor height is unknown, so content is placed relative to eye level.",
		),
		enable: l(
			'renderer.xr.setReferenceSpaceType("local")',
			'renderer.xr.setReferenceSpaceType("local")',
		),
		enableR3F: l(
			'<XRSpace space="local"> の子に置いた物が、この基準に従います。',
			'Content placed inside <XRSpace space="local"> follows this space.',
		),
		needsRequest: false,
	},
	{
		id: "bounded-floor",
		group: "space",
		code: "bounded-floor",
		name: l("境界の中を歩く", "Walking inside a boundary"),
		summary: l(
			"ユーザーが設定した安全な範囲（境界）の中を歩き回る体験のための基準です。",
			"A floor-level origin for experiences where the user walks around inside the safe boundary they set up.",
		),
		experience: l(
			"部屋の中を実際に歩いて移動します。アプリは境界の形を取得でき、その内側に体験を収められます。",
			"The user physically walks around the room. The app can read the boundary shape and keep the experience inside it.",
		),
		enable: l(
			'renderer.xr.setReferenceSpaceType("bounded-floor")',
			'renderer.xr.setReferenceSpaceType("bounded-floor")',
		),
		enableR3F: l("createXRStore({ bounded: true })", "createXRStore({ bounded: true })"),
		needsRequest: true,
	},
	{
		id: "unbounded",
		group: "space",
		code: "unbounded",
		name: l("境界なしで歩く", "Walking without a boundary"),
		summary: l(
			"決まった範囲を持たず、広い場所を歩き回る体験のための基準です。",
			"A reference space with no fixed area, for experiences that roam over a large space.",
		),
		experience: l(
			"部屋をまたいだり屋外を歩いたりしながら使います。原点から離れるほど、位置の基準は少しずつ補正されます。",
			"Used while walking between rooms or outdoors. The further from the origin, the more the tracking gradually corrects itself.",
		),
		enable: l(
			'requiredFeatures に "unbounded" を指定し、setReferenceSpaceType("unbounded")',
			'Request "unbounded" in requiredFeatures, then setReferenceSpaceType("unbounded")',
		),
		enableR3F: l(
			'createXRStore({ bounded: false }) で要求し、<XRSpace space="unbounded"> で使います。',
			'Request it with createXRStore({ bounded: false }) and use it through <XRSpace space="unbounded">.',
		),
		needsRequest: true,
	},
	{
		id: "viewer",
		group: "space",
		code: "viewer",
		name: l("頭に固定する", "Locked to the head"),
		summary: l(
			"ユーザーの頭（端末）そのものを原点とする基準です。",
			"The origin is the user's head (the device) itself.",
		),
		experience: l(
			"この基準に置いた物は、頭を動かしても常に視界の同じ位置に付いてきます。ARで視線の先を調べるときにも使います。",
			"Content placed in this space follows the head and stays at the same spot in view. It is also used to cast a ray from the view in AR.",
		),
		enable: l('session.requestReferenceSpace("viewer")', 'session.requestReferenceSpace("viewer")'),
		enableR3F: l('<XRSpace space="viewer">', '<XRSpace space="viewer">'),
		needsRequest: false,
	},
	{
		id: "controllers",
		group: "input",
		code: "getController()",
		codeR3F: "controller",
		name: l("コントローラー", "Controllers"),
		summary: l(
			"手に持ったコントローラーの位置と向きを追跡し、ボタンで操作します。",
			"Tracks the position and orientation of hand-held controllers, operated with their buttons.",
		),
		experience: l(
			"コントローラーから伸びるレイで対象を指し、引き金を引くと選択（select）、握ると掴む（squeeze）になります。",
			"The user points at a target with a ray from the controller, pulls the trigger to select and grips to squeeze.",
		),
		enable: l("renderer.xr.getController(0)", "renderer.xr.getController(0)"),
		enableR3F: l(
			'既定でモデルとレイが表示され、メッシュの onClick などが届きます。ボタンやスティックは useXRInputSourceState("controller", "right") で読みます。',
			'Models and rays are shown by default, and onClick and similar events on meshes arrive from them. Buttons and thumbsticks are read with useXRInputSourceState("controller", "right").',
		),
		needsRequest: false,
	},
	{
		id: "hand-tracking",
		group: "input",
		code: "hand-tracking",
		name: l("ハンドトラッキング", "Hand tracking"),
		summary: l(
			"コントローラーを持たずに、手と指の関節（片手25か所）の位置を取得します。",
			"Reads the position of hand and finger joints (25 per hand) without controllers.",
		),
		experience: l(
			"自分の手がそのまま見え、親指と人差し指をつまむと選択になります。ボタンを指で直接押すこともできます。",
			"Users see their own hands. Pinching thumb and index finger selects, and buttons can be pressed directly with a fingertip.",
		),
		enable: l(
			'optionalFeatures に "hand-tracking" を指定し、renderer.xr.getHand(0)',
			'Request "hand-tracking" in optionalFeatures, then renderer.xr.getHand(0)',
		),
		enableR3F: l(
			"既定で要求され、手のモデルも表示されます。createXRStore({ handTracking: false }) で外せます。",
			"Requested by default, with hand models shown. createXRStore({ handTracking: false }) turns it off.",
		),
		needsRequest: true,
	},
	{
		id: "plane-detection",
		group: "world",
		code: "plane-detection",
		name: l("平面の検出（ルームキャプチャー）", "Plane detection (room capture)"),
		summary: l(
			"床・壁・机などの平面の位置と形を取得します。",
			"Reads the position and shape of flat surfaces such as the floor, walls and desks.",
		),
		experience: l(
			"ユーザーが事前に部屋をスキャン（スペース設定）した結果が、平面としてアプリに渡ります。未設定なら initiateRoomCapture() でスキャンを促せます。",
			"The result of the user's room scan (space setup) reaches the app as planes. If none exists, initiateRoomCapture() can prompt the scan.",
		),
		enable: l(
			'optionalFeatures に "plane-detection" を指定し、frame.detectedPlanes を読む',
			'Request "plane-detection" in optionalFeatures and read frame.detectedPlanes',
		),
		enableR3F: l(
			"既定で要求されます。useXRPlanes() で平面を取得し、<XRPlaneModel> で形を表示します。",
			"Requested by default. useXRPlanes() returns the planes and <XRPlaneModel> draws their shape.",
		),
		needsRequest: true,
	},
	{
		id: "mesh-detection",
		group: "world",
		code: "mesh-detection",
		name: l("メッシュの検出", "Mesh detection"),
		summary: l(
			"部屋や家具の形を、三角形の集まり（メッシュ）として取得します。",
			"Reads the shape of the room and furniture as a triangle mesh.",
		),
		experience: l(
			"平面では表せない凹凸のある形も分かるので、仮想のボールが家具に当たって跳ね返るような表現ができます。",
			"Uneven shapes that planes cannot describe become available, so a virtual ball can bounce off real furniture.",
		),
		enable: l(
			'optionalFeatures に "mesh-detection" を指定し、frame.detectedMeshes を読む',
			'Request "mesh-detection" in optionalFeatures and read frame.detectedMeshes',
		),
		enableR3F: l(
			"既定で要求されます。useXRMeshes() でメッシュを取得し、<XRMeshModel> で形を表示します。",
			"Requested by default. useXRMeshes() returns the meshes and <XRMeshModel> draws their shape.",
		),
		needsRequest: true,
	},
	{
		id: "hit-test",
		group: "world",
		code: "hit-test",
		name: l("ヒットテスト", "Hit test"),
		summary: l(
			"視線やコントローラーから伸ばしたレイが、現実の面のどこに当たるかを調べます。",
			"Finds where a ray from the view or a controller meets a real-world surface.",
		),
		experience: l(
			"床や机の上に目印が表示され、タップや選択でその位置に物を置けます。",
			"A marker appears on the floor or a table, and a tap or select places an object there.",
		),
		enable: l(
			'requiredFeatures に "hit-test" を指定し、session.requestHitTestSource()',
			'Request "hit-test" in requiredFeatures, then session.requestHitTestSource()',
		),
		enableR3F: l(
			"既定で要求されます。useXRHitTest() か <XRHitTest> で、レイが当たった位置を受け取ります。",
			"Requested by default. useXRHitTest() or <XRHitTest> delivers where the ray hits.",
		),
		needsRequest: true,
	},
	{
		id: "anchors",
		group: "world",
		code: "anchors",
		name: l("アンカー", "Anchors"),
		summary: l(
			"現実空間の特定の位置に目印を固定し、仮想の物体をその場所に留めます。",
			"Pins a marker to a specific place in the real world so that virtual objects stay there.",
		),
		experience: l(
			"置いた物が、歩き回って戻ってきても同じ場所にあります。端末が空間の認識を補正しても、位置がずれません。",
			"A placed object is still in the same spot after the user walks away and comes back, even when the device refines its map.",
		),
		enable: l(
			'optionalFeatures に "anchors" を指定し、frame.createAnchor()',
			'Request "anchors" in optionalFeatures, then frame.createAnchor()',
		),
		enableR3F: l(
			"既定で要求されます。useXRAnchor() でアンカーを作ります。",
			"Requested by default. useXRAnchor() creates an anchor.",
		),
		needsRequest: true,
	},
	{
		id: "depth-sensing",
		group: "world",
		code: "depth-sensing",
		name: l("深度の取得", "Depth sensing"),
		summary: l(
			"現実の物までの距離（奥行き）を取得します。",
			"Reads the distance to real-world surfaces.",
		),
		experience: l(
			"仮想の物体が現実の物の後ろに回ると、正しく隠れて見えます。これがないと、常に手前に描かれて浮いて見えます。",
			"A virtual object passing behind a real one is correctly hidden. Without it, virtual content is always drawn in front and looks pasted on.",
		),
		enable: l(
			'optionalFeatures に "depth-sensing" を指定し、depthSensing の設定を渡す',
			'Request "depth-sensing" in optionalFeatures and pass a depthSensing configuration',
		),
		enableR3F: l(
			"createXRStore({ depthSensing: true })。既定では要求されません。",
			"createXRStore({ depthSensing: true }). It is not requested by default.",
		),
		needsRequest: true,
	},
	{
		id: "light-estimation",
		group: "world",
		code: "light-estimation",
		name: l("照明の推定", "Light estimation"),
		summary: l(
			"現実の照明の向きと明るさを推定します。",
			"Estimates the direction and intensity of real-world lighting.",
		),
		experience: l(
			"仮想の物体の陰影と影の向きが、部屋の照明と揃います。",
			"Shading and shadow direction of virtual objects match the lighting of the room.",
		),
		enable: l(
			'optionalFeatures に "light-estimation" を指定し、XREstimatedLight を使う',
			'Request "light-estimation" in optionalFeatures and use XREstimatedLight',
		),
		needsRequest: true,
	},
	{
		id: "dom-overlay",
		group: "display",
		code: "dom-overlay",
		name: l("DOMオーバーレイ", "DOM overlay"),
		summary: l(
			"ARの表示の上に、HTMLの要素を重ねて表示します。",
			"Shows HTML elements on top of the AR view.",
		),
		experience: l(
			"スマートフォンのARで、カメラ映像の上にボタンや説明文が表示され、タップで操作できます。",
			"In smartphone AR, buttons and text appear over the camera image and respond to taps.",
		),
		enable: l(
			"ARButton が既定で要求します。domOverlay: { root } で重ねる要素を指定できます。",
			"ARButton requests it by default. domOverlay: { root } chooses the element to overlay.",
		),
		enableR3F: l(
			"既定で要求されます。<XRDomOverlay> の子に書いたHTMLが、ARの表示に重なります。",
			"Requested by default. HTML written inside <XRDomOverlay> is overlaid on the AR view.",
		),
		needsRequest: true,
	},
	{
		id: "layers",
		group: "display",
		code: "layers",
		name: l("レイヤー", "Layers"),
		summary: l(
			"文字や動画を、3Dの描画とは別の層としてシステムに合成させます。",
			"Lets the system composite text or video as a separate layer from the 3D rendering.",
		),
		experience: l(
			"パネルの文字や動画が、3Dの中に描くよりもくっきり見えます。",
			"Text panels and video look sharper than when drawn inside the 3D scene.",
		),
		enable: l(
			"VRButton と XRButton が既定で要求します。XRWebGLBinding でレイヤーを作ります。",
			"VRButton and XRButton request it by default. Layers are created through XRWebGLBinding.",
		),
		enableR3F: l(
			"既定で要求されます。<XRLayer> でレイヤーを作ります。",
			"Requested by default. <XRLayer> creates a layer.",
		),
		needsRequest: true,
	},
	{
		id: "postprocessing",
		group: "render",
		code: "EffectComposer",
		codeR3F: "<EffectComposer>",
		name: l("ポストエフェクト", "Post-processing"),
		summary: l(
			"描き終えた画面全体に、発光やぼかしなどの加工を重ねる処理です。XRでは基本的に避けます。",
			"Effects such as bloom or blur applied to the whole finished image. Generally avoided in XR.",
		),
		experience: l(
			"XRでは左右の目のぶんを描いたうえで、効果の数だけ画面全体を描き直します。1フレームの時間に収まらなくなり、映像がカクついて酔いやすくなります。",
			"In XR both eyes are rendered, then the whole image is redrawn once per effect. The frame no longer fits its time budget, and the stutter causes discomfort.",
		),
		enable: l(
			"XRセッション中は composer.render() を使わず、renderer.render(scene, camera) で直接描画します。",
			"During an XR session, render directly with renderer.render(scene, camera) instead of composer.render().",
		),
		enableR3F: l(
			"XRセッション中は <EffectComposer> を描画しないようにします（セッションがないときだけ描画する）。",
			"Do not render <EffectComposer> during an XR session (render it only when there is no session).",
		),
		needsRequest: false,
	},
	{
		id: "antialias",
		group: "render",
		code: "antialias: true",
		name: l("アンチエイリアス", "Antialiasing"),
		summary: l(
			"輪郭のギザギザをなめらかにする設定です。",
			"The setting that smooths jagged edges.",
		),
		experience: l(
			"無効だと、頭を少し動かすだけで輪郭がちらついて見えます。ヘッドセットでは特に目立ちます。",
			"Without it, edges shimmer with the slightest head movement. This is especially noticeable in a headset.",
		),
		enable: l("new WebGLRenderer({ antialias: true })", "new WebGLRenderer({ antialias: true })"),
		enableR3F: l(
			"React Three Fiberの既定で有効です。<Canvas gl={{ antialias: false }}> で無効になります。",
			"On by default in React Three Fiber. <Canvas gl={{ antialias: false }}> turns it off.",
		),
		needsRequest: false,
	},
	{
		id: "foveation",
		group: "render",
		code: "setFoveation()",
		codeR3F: "foveation",
		name: l("固定中心窩レンダリング", "Fixed foveated rendering"),
		summary: l(
			"視野の中央はそのまま、周辺だけ解像度を下げて負荷を減らす機能です。",
			"Keeps the centre of the view sharp and lowers the resolution at the edges to reduce load.",
		),
		experience: l(
			"正面はくっきり見え、視野の端が少し粗くなります。端に細かい文字を置くと読みにくくなります。",
			"The centre looks sharp while the edges get slightly coarse. Small text near the edges becomes harder to read.",
		),
		enable: l(
			"renderer.xr.setFoveation(値)。0 で無効、1 で最も強くなります。",
			"renderer.xr.setFoveation(value): 0 turns it off, 1 is the strongest.",
		),
		enableR3F: l(
			"createXRStore({ foveation: 値 })。0 で無効、1 で最も強くなります。",
			"createXRStore({ foveation: value }): 0 turns it off, 1 is the strongest.",
		),
		needsRequest: false,
	},
	{
		id: "shadows",
		group: "render",
		code: "shadowMap.enabled",
		codeR3F: "<Canvas shadows>",
		name: l("リアルタイムシャドウ", "Real-time shadows"),
		summary: l(
			"ライトの位置からシーンをもう一度描いて、影を作る処理です。",
			"Renders the scene again from the light to produce shadows.",
		),
		experience: l(
			"物が床に落とす影で、位置関係がつかみやすくなります。そのぶん描画の量が増えます。",
			"Shadows on the floor make spatial relationships easier to read, at the cost of extra rendering.",
		),
		enable: l(
			"renderer.shadowMap.enabled = true と light.castShadow = true",
			"renderer.shadowMap.enabled = true and light.castShadow = true",
		),
		enableR3F: l(
			"<Canvas shadows> と <directionalLight castShadow>",
			"<Canvas shadows> and <directionalLight castShadow>",
		),
		needsRequest: false,
	},
];

export const FEATURE_BY_ID = new Map(FEATURES.map((feature) => [feature.id, feature]));

/** その機能を、コードに書く名前で表したもの。React Three Fiberのプロジェクトではその書き方にする。 */
export function featureCode(feature: FeatureInfo, r3f: boolean): string {
	return r3f && feature.codeR3F ? feature.codeR3F : feature.code;
}

export const FEATURE_REFERENCES = {
	mixedReality: "https://developers.meta.com/horizon/documentation/web/webxr-mixed-reality/",
} as const;
