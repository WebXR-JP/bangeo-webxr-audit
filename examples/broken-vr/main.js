// わざと問題を残したサンプル。
// デスクトップ向けに書いたThree.jsのコードへVRButtonだけを足した、よくある状態を再現している。
// 検査: node dist/cli.js webxr audit examples/broken-vr
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202028);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 100);
camera.position.set(0, 4, 8);

const renderer = new THREE.WebGLRenderer();
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

const light = new THREE.DirectionalLight(0xffffff, 2);
light.castShadow = true;
light.shadow.mapSize.set(4096, 4096);
scene.add(light);

const floor = new THREE.Mesh(
	new THREE.PlaneGeometry(20, 20),
	new THREE.MeshStandardMaterial({ color: 0x8a8a94 }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const hand = renderer.xr.getHand(0);
scene.add(hand);

const controller = renderer.xr.getController(0);
scene.add(controller);

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
window.addEventListener('pointermove', (event) => {
	pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
	pointer.y = -(event.clientY / window.innerHeight) * 2 + 1;
});

const clock = new THREE.Clock();

function animate() {
	requestAnimationFrame(animate);

	const delta = clock.getDelta();
	rig.rotation.y += delta * 0.5;
	rig.rotation.z = Math.sin(clock.elapsedTime) * 0.1;
	camera.position.x = Math.sin(clock.elapsedTime) * 2;

	raycaster.setFromCamera(pointer, camera);
	const hits = raycaster.intersectObjects(scene.children, true);
	if (hits.length > 0) {
		const marker = new THREE.Mesh(new THREE.SphereGeometry(0.05), new THREE.MeshBasicMaterial());
		marker.position.copy(hits[0].point);
		scene.add(marker);
	}

	renderer.render(scene, camera);
}

animate();
