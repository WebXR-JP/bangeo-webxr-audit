// わざと問題を残した React Three Fiber のサンプルです。
// `npx bangeo webxr audit examples/broken-r3f` で、どの問題が見つかるかを確かめられます。
import { Html, MeshTransmissionMaterial, PointerLockControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { Bloom, DepthOfField, EffectComposer } from "@react-three/postprocessing";
import { createXRStore, useXRControllerLocomotion, XROrigin } from "@react-three/xr";
import { useEffect, useRef } from "react";
import * as THREE from "three";

// 問題: 描画解像度を半分に下げ、固定中心窩レンダリングを切り、コントローラーの表示も消している
const store = createXRStore({
	frameBufferScaling: "low",
	foveation: 0,
	controller: false,
});

function Player() {
	const origin = useRef(null);
	// 問題: 視界が連続して回るスムーズターンにしている。テレポートなどの別の移動手段もない
	useXRControllerLocomotion(origin, { speed: 3 }, { type: "smooth" });
	// 問題: ユーザーの立ち位置を前に傾けている
	return <XROrigin ref={origin} rotation={[0.2, 0, 0]} />;
}

function Spinner() {
	const mesh = useRef(null);
	useFrame((state, delta) => {
		// 問題: 毎フレーム、ジオメトリーを作り直している
		mesh.current.geometry = new THREE.TorusKnotGeometry(0.4, 0.12, 128, 16);
		mesh.current.rotation.y += delta;
		// 問題: XRセッション中は無視されるカメラ操作
		state.camera.position.x = Math.sin(state.clock.elapsedTime) * 2;
	});
	return (
		<mesh ref={mesh} position={[0, 1.4, -2]} castShadow>
			<torusKnotGeometry args={[0.4, 0.12, 128, 16]} />
			{/* 問題: 毎フレーム、シーン全体を描き直すマテリアル */}
			<MeshTransmissionMaterial thickness={0.4} />
		</mesh>
	);
}

function Label() {
	// 問題: DOMで作ったラベルは、没入型VRでは見えない
	return (
		<Html position={[0, 2.2, -2]} center>
			<p>ようこそ</p>
		</Html>
	);
}

export default function App() {
	// 問題: ユーザー操作を待たずにVRに入ろうとしている
	useEffect(() => {
		store.enterVR();
	}, []);

	return (
		<Canvas shadows camera={{ position: [0, 1.6, 6] }}>
			{/* 問題: <XR store={store}> がないので、ストアがThree.jsにつながらない */}
			<Player />
			<Spinner />
			<Label />
			<directionalLight castShadow position={[3, 5, 2]} shadow-mapSize={[4096, 4096]} />
			<PointerLockControls />
			{/* 問題: XRセッション中もポストエフェクトをかけ続ける */}
			<EffectComposer>
				<Bloom />
				<DepthOfField />
			</EffectComposer>
		</Canvas>
	);
}
