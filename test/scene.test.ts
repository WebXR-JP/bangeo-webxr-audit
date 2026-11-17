import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { CheckResult } from "../src/core/types.js";
import { auditScene, formatSceneReport } from "../src/scene.js";

function byId(checks: CheckResult[]): Map<string, CheckResult> {
	return new Map(checks.map((check) => [check.rule.id, check]));
}

function setup() {
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
	scene.add(camera);
	return { scene, camera };
}

function box(): THREE.Mesh {
	return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
}

describe("auditScene", () => {
	it("小さなシーンでは指摘を出さない", () => {
		const { scene, camera } = setup();
		scene.add(box(), new THREE.DirectionalLight(), new THREE.AmbientLight());
		const result = auditScene({ scene, camera });
		expect(result.summary.errors + result.summary.warnings).toBe(0);
		// 立方体は12三角形。両眼ぶんで24。
		expect(result.stats).toMatchObject({
			drawCalls: 1,
			triangles: 12,
			frameDrawCalls: 2,
			frameTriangles: 24,
			directLights: 1,
		});
		expect(result.viewer).toEqual({ position: [0, 1.6, 0], assumed: true });
	});

	it("ドローコールが予算を超えると警告する", () => {
		const { scene, camera } = setup();
		for (let i = 0; i < 150; i += 1) scene.add(box());
		const check = byId(auditScene({ scene, camera }).checks).get("performance/scene-draw-calls");
		expect(check?.status).toBe("warning");
		expect(check?.findings[0]?.data).toMatchObject({ value: 300, warn: 200 });
		// Quest 3 の予算（300まで）なら収まる
		expect(
			byId(auditScene({ scene, camera, budgets: { device: "quest3" } }).checks).get(
				"performance/scene-draw-calls",
			)?.status,
		).toBe("pass");
	});

	it("影を落とす点光源と、多すぎるライトを指摘する", () => {
		const { scene, camera } = setup();
		const point = new THREE.PointLight();
		point.castShadow = true;
		scene.add(point, new THREE.SpotLight(), new THREE.DirectionalLight());
		const caster = box();
		caster.castShadow = true;
		scene.add(caster);
		const result = auditScene({ scene, camera });
		expect(byId(result.checks).get("performance/scene-lights")?.findings).toHaveLength(2);
		// 点光源の影は6方向ぶん: 1 × 2（両眼）+ 1 × 6
		expect(result.stats.frameDrawCalls).toBe(8);
	});

	it("大きなテクスチャーを、展開後の大きさで指摘する", () => {
		const { scene, camera } = setup();
		const mesh = box();
		(mesh.material as THREE.MeshStandardMaterial).map = {
			isTexture: true,
			uuid: "huge",
			name: "albedo",
			image: { width: 8192, height: 4096 },
		} as unknown as THREE.Texture;
		scene.add(mesh);
		const finding = byId(auditScene({ scene, camera }).checks).get("performance/scene-textures")
			?.findings[0];
		expect(finding?.severity).toBe("error");
		// 8192 × 4096 × 4バイト × 4/3（ミップマップ）= 約171MB
		expect(finding?.data).toMatchObject({ megabytes: 171 });
	});

	it("近すぎるUIと、小さすぎる文字を指摘する", () => {
		const { scene, camera } = setup();
		const panel = box();
		panel.name = "menu";
		panel.userData.xrAudit = { role: "ui" };
		panel.position.set(0, 1.6, -0.3);
		const caption = box();
		caption.name = "caption";
		caption.userData.xrAudit = { role: "text", fontSize: 0.02 };
		caption.position.set(0, 1.6, -2);
		const title = box();
		title.userData.xrAudit = { role: "text", fontSize: 0.1 };
		title.position.set(0, 1.6, -2);
		scene.add(panel, caption, title);

		const checks = byId(auditScene({ scene, camera }).checks);
		const close = checks.get("comfort/ui-too-close")?.findings ?? [];
		expect(close).toHaveLength(1);
		expect(close[0]?.target).toBe('Mesh "menu"');
		expect(close[0]?.data).toMatchObject({ distance: 0.3 });

		const small = checks.get("visibility/text-too-small")?.findings ?? [];
		expect(small).toHaveLength(1);
		// 2m先の高さ0.02mは約0.57°。エラーのしきい値0.8°を下回る。
		expect(small[0]).toMatchObject({ severity: "error", target: 'Mesh "caption"' });
		expect(small[0]?.data).toMatchObject({ degrees: 0.57, distance: 2 });
	});

	it("カメラの子にした表示を、頭に固定された表示として知らせる", () => {
		const { scene, camera } = setup();
		const hud = box();
		hud.position.set(0, 0, -1);
		camera.add(hud);
		const check = byId(auditScene({ scene, camera }).checks).get("comfort/head-locked-content");
		expect(check?.status).toBe("info");
	});

	it("結果をテキストにできる", () => {
		const { scene, camera } = setup();
		scene.add(box());
		const text = formatSceneReport(auditScene({ scene, camera }), "ja");
		expect(text).toContain("ドローコール 2");
		expect(text).toContain("✓ ドローコール数が予算に収まっている");
	});
});
