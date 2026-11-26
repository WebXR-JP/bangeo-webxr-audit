// わざと問題を残した、ワールドのサンプルです。
// XRセッションを開始するコードは含みません。セッションの開始をプラットフォームが
// 受け持つ構成を想定しています。ふつうのページでは動きますが、XRセッションに入ると止まる書き方が残っています。
// `npx bangeo webxr audit examples/broken-world` で、どの問題が見つかるかを確かめられます。
import { useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { SRGBColorSpace, TextureLoader } from "three";

const loader = new TextureLoader();

async function loadPhoto(url) {
	const texture = await loader.loadAsync(url);
	// 問題: decode() の完了を待っている。単体VRのヘッドセットでは、XRセッション中は終わらない
	await texture.image.decode();
	texture.colorSpace = SRGBColorSpace;
	return texture;
}

async function fadeIn(material) {
	material.opacity = 0;
	// 問題: 次のフレームを待っている。XRセッション中は window.requestAnimationFrame が呼ばれない
	await new Promise((resolve) => requestAnimationFrame(resolve));
	material.opacity = 1;
}

function Photo({ url, position }) {
	const [texture, setTexture] = useState(null);
	const material = useRef(null);
	const gl = useThree((state) => state.gl);

	useEffect(() => {
		let alive = true;
		loadPhoto(url).then((loaded) => {
			if (!alive) return;
			// 表示の瞬間に引っかからないよう、GPUにも先に送っておく
			gl.initTexture(loaded);
			setTexture(loaded);
		});
		return () => {
			alive = false;
		};
	}, [url, gl]);

	useEffect(() => {
		if (texture) fadeIn(material.current);
	}, [texture]);

	if (!texture) return null;
	return (
		<mesh position={position}>
			<planeGeometry args={[1.6, 0.9]} />
			<meshBasicMaterial ref={material} map={texture} transparent />
		</mesh>
	);
}

function Mobile() {
	const group = useRef(null);

	useEffect(() => {
		let id = 0;
		// 問題: window.requestAnimationFrame で回すループ。XRセッション中は止まる
		const tick = () => {
			group.current.rotation.y += 0.005;
			id = requestAnimationFrame(tick);
		};
		id = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(id);
	}, []);

	return (
		<group ref={group} position={[0, 2.4, -3]}>
			<mesh position={[-0.6, 0, 0]}>
				<sphereGeometry args={[0.12]} />
				<meshStandardMaterial color="#e11d48" />
			</mesh>
			<mesh position={[0.6, 0, 0]}>
				<sphereGeometry args={[0.12]} />
				<meshStandardMaterial color="#2a78d6" />
			</mesh>
		</group>
	);
}

export function World({ photos }) {
	return (
		<>
			<ambientLight intensity={0.8} />
			{photos.map((url, index) => (
				<Photo key={url} url={url} position={[index * 1.8 - 1.8, 1.5, -3]} />
			))}
			<Mobile />
		</>
	);
}
