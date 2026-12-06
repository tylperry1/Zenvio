"use client";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { OfficePayload } from "./types";

type Office = OfficePayload["office"];
type Room = Office["rooms"][number];

const STATUS_COLORS: Record<string, string> = {
  idle: "#8391ad",
  working: "#4f74ff",
  researching: "#1fb9a4",
  reviewing: "#9a72f0",
  waiting: "#d79a2b",
  awaiting_approval: "#d79a2b",
  blocked: "#e0525c",
  offline: "#4b5871",
};

type Entry = {
  department: string;
  status: string;
  name: string;
  statusLabel: string;
  ring: THREE.Mesh;
  ringMaterial: THREE.MeshStandardMaterial;
  screenMaterial: THREE.MeshStandardMaterial;
  light: THREE.PointLight;
  bodyMaterial: THREE.MeshStandardMaterial;
  labelTexture: THREE.CanvasTexture;
  labelCanvas: HTMLCanvasElement;
  draw: (room: Room) => void;
};

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

export default function Office3D({
  office,
  onSelect,
}: {
  office: Office;
  onSelect: (department: string) => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const officeRef = useRef(office);
  const selectRef = useRef(onSelect);
  const updateRef = useRef<((next: Office) => void) | null>(null);
  const [failed, setFailed] = useState(false);

  officeRef.current = office;
  selectRef.current = onSelect;

  useEffect(() => {
    const host = mount.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      setFailed(true);
      return;
    }

    const width = Math.max(320, host.clientWidth);
    const height = Math.max(360, host.clientHeight || 520);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    renderer.domElement.setAttribute(
      "aria-label",
      "Interactive 3D Zenvio headquarters. Drag to orbit and select a director.",
    );
    renderer.domElement.setAttribute("role", "img");

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0d1429");
    scene.fog = new THREE.Fog("#0d1429", 32, 58);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 120);
    const target = new THREE.Vector3(0, 0.6, -0.6);
    let theta = 0.18;
    let phi = 0.82;
    let radius = 27;

    const placeCamera = () => {
      camera.position.set(
        target.x + radius * Math.sin(phi) * Math.sin(theta),
        target.y + radius * Math.cos(phi),
        target.z + radius * Math.sin(phi) * Math.cos(theta),
      );
      camera.lookAt(target);
    };
    placeCamera();

    scene.add(new THREE.HemisphereLight(0xa9bcff, 0x0a1022, 0.85));
    const key = new THREE.DirectionalLight(0xffffff, 1.65);
    key.position.set(12, 22, 14);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x6f8dff, 0.55);
    rim.position.set(-14, 10, -16);
    scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(46, 38),
      new THREE.MeshStandardMaterial({ color: "#111a33", roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const grid = new THREE.GridHelper(46, 46, 0x243356, 0x1a2543);
    grid.position.y = 0.012;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.45;
    scene.add(grid);

    const clickables: THREE.Object3D[] = [];
    const entries = new Map<string, Entry>();

    const wallMaterial = new THREE.MeshStandardMaterial({
      color: "#1b2742",
      roughness: 0.9,
    });
    const surfaceMaterial = new THREE.MeshStandardMaterial({
      color: "#18223a",
      roughness: 0.92,
    });
    const deskMaterial = new THREE.MeshStandardMaterial({
      color: "#2c3855",
      roughness: 0.7,
      metalness: 0.1,
    });
    const steelMaterial = new THREE.MeshStandardMaterial({
      color: "#3a4664",
      roughness: 0.55,
      metalness: 0.35,
    });

    function markClickable(object: THREE.Object3D, department: string) {
      object.userData.department = department;
      clickables.push(object);
    }

    function addLabel(
      group: THREE.Group,
      text: string,
      y: number,
      scale = 1,
      tone = "#8fa4d8",
    ) {
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 128;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.fillStyle = "rgba(9,14,30,0.72)";
      roundedRect(context, 4, 16, 504, 96, 24);
      context.fill();
      context.fillStyle = tone;
      context.font = "600 30px Inter, system-ui, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(text.slice(0, 34), 256, 64);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }),
      );
      sprite.scale.set(3.2 * scale, 0.8 * scale, 1);
      sprite.position.y = y;
      group.add(sprite);
    }

    function buildRoom(room: Room, position: THREE.Vector3, size: [number, number]) {
      const group = new THREE.Group();
      group.position.copy(position);
      const [w, d] = size;

      const platform = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.16, d),
        surfaceMaterial.clone(),
      );
      platform.position.y = 0.08;
      group.add(platform);
      markClickable(platform, room.department);

      const wallBack = new THREE.Mesh(
        new THREE.BoxGeometry(w, 1.9, 0.1),
        wallMaterial,
      );
      wallBack.position.set(0, 1.03, -d / 2);
      group.add(wallBack);
      const wallSide = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 1.9, d),
        wallMaterial,
      );
      wallSide.position.set(-w / 2, 1.03, 0);
      group.add(wallSide);

      const accentStrip = new THREE.Mesh(
        new THREE.BoxGeometry(w - 0.3, 0.06, 0.03),
        new THREE.MeshStandardMaterial({
          color: room.accent,
          emissive: room.accent,
          emissiveIntensity: 0.85,
        }),
      );
      accentStrip.position.set(0, 1.72, -d / 2 + 0.07);
      group.add(accentStrip);

      const light = new THREE.PointLight(new THREE.Color(room.accent), 0.5, 9, 2);
      light.position.set(0, 2.6, 0.2);
      group.add(light);

      // Desk
      const desk = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.9), deskMaterial);
      desk.position.set(0, 0.76, 0.75);
      group.add(desk);
      for (const x of [-0.92, 0.92]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.72, 0.07), steelMaterial);
        leg.position.set(x, 0.4, 0.75);
        group.add(leg);
      }
      markClickable(desk, room.department);

      // Monitor
      const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.5, 0.05), steelMaterial);
      monitor.position.set(0.42, 1.11, 0.5);
      monitor.rotation.y = -0.35;
      group.add(monitor);
      const screenMaterial = new THREE.MeshStandardMaterial({
        color: "#0a1122",
        emissive: new THREE.Color(STATUS_COLORS[room.agent.status] || "#4f74ff"),
        emissiveIntensity: 0.25,
      });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.4), screenMaterial);
      screen.position.set(0.42, 1.11, 0.475);
      screen.rotation.y = -0.35;
      group.add(screen);

      // Chair + figure
      const chair = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.12, 16), steelMaterial);
      chair.position.set(0, 0.52, 0.05);
      group.add(chair);

      const bodyMaterial = new THREE.MeshStandardMaterial({
        color: room.paused ? "#4d5a75" : "#2c3b60",
        roughness: 0.7,
      });
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.5, 8, 14), bodyMaterial);
      torso.position.set(0, 1.02, 0.05);
      group.add(torso);
      const headMaterial = new THREE.MeshStandardMaterial({
        color: "#d8b79a",
        roughness: 0.8,
      });
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 16), headMaterial);
      head.position.set(0, 1.62, 0.05);
      group.add(head);

      const ringMaterial = new THREE.MeshStandardMaterial({
        color: new THREE.Color(STATUS_COLORS[room.agent.status] || "#8391ad"),
        emissive: new THREE.Color(STATUS_COLORS[room.agent.status] || "#8391ad"),
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.75,
        roughness: 0.4,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.035, 8, 40), ringMaterial);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.19, 0.05);
      group.add(ring);

      // Plant
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.13, 0.26, 12),
        new THREE.MeshStandardMaterial({ color: "#33405e", roughness: 0.9 }),
      );
      pot.position.set(-w / 2 + 0.5, 0.3, d / 2 - 0.5);
      group.add(pot);
      const leaves = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.3, 0),
        new THREE.MeshStandardMaterial({ color: "#2e6b5e", roughness: 0.95 }),
      );
      leaves.position.set(-w / 2 + 0.5, 0.62, d / 2 - 0.5);
      group.add(leaves);

      // Label above the desk
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 192;
      const context = canvas.getContext("2d");
      const labelTexture = new THREE.CanvasTexture(canvas);
      labelTexture.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: labelTexture, transparent: true, depthWrite: false }),
      );
      label.scale.set(3.5, 1.3, 1);
      label.position.set(0, 2.55, 0.4);

      const draw = (next: Room) => {
        if (!context) return;
        const status = next.paused ? "offline" : next.agent.status;
        const color = STATUS_COLORS[status] || "#8391ad";
        context.clearRect(0, 0, 512, 192);
        context.fillStyle = "rgba(8,13,28,0.88)";
        roundedRect(context, 4, 6, 504, 180, 26);
        context.fill();
        context.fillStyle = color;
        roundedRect(context, 4, 6, 12, 180, 6);
        context.fill();
        context.fillStyle = "#f2f5ff";
        context.font = "650 38px Inter, system-ui, sans-serif";
        context.textAlign = "left";
        context.textBaseline = "middle";
        context.fillText(next.agent.name.slice(0, 20), 36, 66);
        context.fillStyle = "#a9b8dd";
        context.font = "500 26px Inter, system-ui, sans-serif";
        context.fillText(next.name.slice(0, 24), 36, 106);
        context.fillStyle = color;
        context.font = "600 24px Inter, system-ui, sans-serif";
        context.fillText(
          (next.paused ? "Offline" : next.agent.statusLabel).slice(0, 26),
          36,
          148,
        );
        labelTexture.needsUpdate = true;
      };

      draw(room);
      group.add(label);
      markClickable(label, room.department);

      addLabel(group, room.room, 0.55, 0.72, room.accent);

      entries.set(room.department, {
        department: room.department,
        status: room.paused ? "offline" : room.agent.status,
        name: room.agent.name,
        statusLabel: room.agent.statusLabel,
        ring,
        ringMaterial,
        screenMaterial,
        light,
        bodyMaterial,
        labelTexture,
        labelCanvas: canvas,
        draw,
      });

      scene.add(group);
      return group;
    }

    // Executive suite
    const suite = new THREE.Group();
    suite.position.set(0, 0, -8.2);
    const suitePlatform = new THREE.Mesh(
      new THREE.BoxGeometry(9.5, 0.18, 5.4),
      new THREE.MeshStandardMaterial({ color: "#1d2a48", roughness: 0.9 }),
    );
    suitePlatform.position.y = 0.09;
    suite.add(suitePlatform);
    const suiteWall = new THREE.Mesh(new THREE.BoxGeometry(9.5, 2.6, 0.12), wallMaterial);
    suiteWall.position.set(0, 1.4, -2.7);
    suite.add(suiteWall);
    const suiteGlow = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.08, 0.05),
      new THREE.MeshStandardMaterial({
        color: "#365cff",
        emissive: "#365cff",
        emissiveIntensity: 0.9,
      }),
    );
    suiteGlow.position.set(0, 2.35, -2.62);
    suite.add(suiteGlow);
    const suiteDesk = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 0.14, 1.15),
      new THREE.MeshStandardMaterial({ color: "#33415f", roughness: 0.55 }),
    );
    suiteDesk.position.set(0, 0.82, 1.1);
    suite.add(suiteDesk);
    const suiteChair = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.34, 0.16, 18),
      steelMaterial,
    );
    suiteChair.position.set(0, 0.56, 0.1);
    suite.add(suiteChair);
    const suiteLight = new THREE.PointLight(0x4f74ff, 0.7, 12, 2);
    suiteLight.position.set(0, 3, 0);
    suite.add(suiteLight);
    addLabel(suite, "Executive suite · Tyler, CEO", 2.9, 1, "#b9c8ff");
    scene.add(suite);

    // Conference room
    const conference = new THREE.Group();
    conference.position.set(0, 0, 4.6);
    const confPlatform = new THREE.Mesh(
      new THREE.BoxGeometry(8, 0.18, 5.2),
      surfaceMaterial.clone(),
    );
    confPlatform.position.y = 0.09;
    conference.add(confPlatform);
    const confScreen = new THREE.Mesh(
      new THREE.BoxGeometry(3.1, 1.5, 0.08),
      new THREE.MeshStandardMaterial({
        color: "#0b1326",
        emissive: "#2c3b60",
        emissiveIntensity: 0.4,
      }),
    );
    confScreen.position.set(0, 1.5, -2.5);
    conference.add(confScreen);
    const table = new THREE.Mesh(
      new THREE.CylinderGeometry(1.7, 1.7, 0.16, 32),
      new THREE.MeshStandardMaterial({ color: "#2b3752", roughness: 0.5 }),
    );
    table.position.set(0, 0.78, 0.1);
    conference.add(table);
    const tableLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.7, 14), steelMaterial);
    tableLeg.position.set(0, 0.4, 0.1);
    conference.add(tableLeg);
    for (let index = 0; index < 6; index += 1) {
      const angle = (index / 6) * Math.PI * 2;
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.12, 14), steelMaterial);
      seat.position.set(Math.cos(angle) * 2.25, 0.54, 0.1 + Math.sin(angle) * 2.05);
      conference.add(seat);
    }
    const confLight = new THREE.PointLight(0x8fa4ff, 0.55, 12, 2);
    confLight.position.set(0, 3.2, 0);
    conference.add(confLight);
    addLabel(conference, "Conference room", 2.6, 0.85, "#c3d0f5");
    scene.add(conference);

    const layout: [Office["rooms"][number] | undefined, THREE.Vector3, [number, number]][] = [
      [officeRef.current.rooms.find((room) => room.department === "marketing"), new THREE.Vector3(8.6, 0, -7.2), [6.4, 4.8]],
      [officeRef.current.rooms.find((room) => room.department === "technology"), new THREE.Vector3(-8.6, 0, -7.2), [6.4, 4.8]],
      [officeRef.current.rooms.find((room) => room.department === "finance"), new THREE.Vector3(-8.6, 0, 4.6), [6.4, 4.8]],
      [officeRef.current.rooms.find((room) => room.department === "operations"), new THREE.Vector3(8.6, 0, 4.6), [6.4, 4.8]],
      [officeRef.current.rooms.find((room) => room.department === "legal"), new THREE.Vector3(0, 0, -2), [6.4, 4.8]],
    ];
    for (const [room, position, size] of layout)
      if (room) buildRoom(room, position, size);

    const apply = (next: Office) => {
      for (const room of next.rooms) {
        const entry = entries.get(room.department);
        if (!entry) continue;
        const status = room.paused ? "offline" : room.agent.status;
        const color = STATUS_COLORS[status] || "#8391ad";
        entry.status = status;
        entry.ringMaterial.color.set(color);
        entry.ringMaterial.emissive.set(color);
        entry.screenMaterial.emissive.set(color);
        entry.bodyMaterial.color.set(room.paused ? "#4d5a75" : "#2c3b60");
        entry.light.color.set(room.accent);
        entry.light.intensity = room.paused ? 0.18 : 0.5;
        entry.draw({
          ...room,
          agent: {
            ...room.agent,
            status: status as Room["agent"]["status"],
            statusLabel: room.paused ? "Offline" : room.agent.statusLabel,
          },
          paused: room.paused,
        });
      }
    };
    updateRef.current = apply;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragging = false;
    let travelled = 0;
    let lastX = 0;
    let lastY = 0;

    const hit = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const intersections = raycaster.intersectObjects(clickables, false);
      for (const intersection of intersections) {
        let node: THREE.Object3D | null = intersection.object;
        while (node) {
          if (typeof node.userData.department === "string")
            return node.userData.department as string;
          node = node.parent;
        }
      }
      return null;
    };

    const onPointerDown = (event: PointerEvent) => {
      dragging = true;
      travelled = 0;
      lastX = event.clientX;
      lastY = event.clientY;
      renderer.domElement.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (dragging) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;
        travelled += Math.abs(dx) + Math.abs(dy);
        theta -= dx * 0.006;
        phi = Math.min(1.24, Math.max(0.34, phi - dy * 0.004));
        placeCamera();
        return;
      }
      renderer.domElement.style.cursor = hit(event) ? "pointer" : "grab";
    };
    const onPointerUp = (event: PointerEvent) => {
      const department = travelled < 7 ? hit(event) : null;
      dragging = false;
      try {
        renderer.domElement.releasePointerCapture(event.pointerId);
      } catch {
        /* pointer already released */
      }
      if (department) selectRef.current(department);
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      radius = Math.min(38, Math.max(13, radius + event.deltaY * 0.02));
      placeCamera();
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    const resize = () => {
      const nextWidth = Math.max(320, host.clientWidth);
      const nextHeight = Math.max(360, host.clientHeight || 520);
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight, false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let frame = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      frame = requestAnimationFrame(animate);
      const time = clock.getElapsedTime();
      for (const entry of entries.values()) {
        if (entry.status === "working") {
          entry.ring.scale.setScalar(1 + Math.sin(time * 2.2) * 0.05);
          entry.ringMaterial.emissiveIntensity = 0.85 + Math.sin(time * 2.2) * 0.25;
          entry.screenMaterial.emissiveIntensity = 0.9;
        } else if (entry.status === "awaiting_approval" || entry.status === "waiting") {
          entry.ringMaterial.opacity = 0.5 + Math.sin(time * 1.4) * 0.22;
          entry.screenMaterial.emissiveIntensity = 0.35;
        } else {
          entry.ring.scale.setScalar(1);
          entry.ringMaterial.opacity = 0.7;
          entry.ringMaterial.emissiveIntensity = 0.6;
          entry.screenMaterial.emissiveIntensity = 0.15;
        }
      }
      renderer.render(scene, camera);
    };
    animate();

    // Initial state (scene was built from the current office snapshot).
    apply(officeRef.current);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      updateRef.current = null;
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else material?.dispose();
      });
      for (const entry of entries.values()) entry.labelTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === host)
        host.removeChild(renderer.domElement);
    };
    // Scene is built once; live state is applied by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    updateRef.current?.(office);
  }, [office]);

  if (failed)
    return (
      <div className="hq-office-loading">
        This browser could not start WebGL. Use the 2D floor, which shows the same live
        state.
      </div>
    );

  return <div className="hq-3d-canvas" ref={mount} />;
}
