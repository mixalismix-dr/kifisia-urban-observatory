import { MercatorCoordinate } from 'maplibre-gl';
import * as THREE from 'three';

const origin = MercatorCoordinate.fromLngLat([23.82, 38.09]);
const unit = origin.meterInMercatorCoordinateUnits();
function point(coord) {
  const p = MercatorCoordinate.fromLngLat(coord);
  return [(p.x - origin.x) / unit, (p.y - origin.y) / unit];
}

// A single batch of nearby details. The full municipal shell stays in MapLibre.
export function facades(map, features) {
  const capacity = 36000;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), capacity);
  mesh.frustumCulled = false;
  const part = new THREE.Object3D();
  const color = new THREE.Color();
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.Camera();
  const local = new THREE.Matrix4().makeTranslation(origin.x, origin.y, 0).scale(new THREE.Vector3(unit, unit, unit));
  const outlines = features.flatMap(({ geometry, properties }) => {
    if (properties.ml || properties.basis === 'assumed' || properties.height_m < 2.7 ||
        !['yes','residential','house','apartments','detached','commercial','office','hotel','school','hospital','public','retail'].includes(properties.kind)) return [];
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    return polygons.map(([ring]) => ({ ring, anchor: point(ring[0]), height: properties.height_m,
      levels: properties.levels, residential: ['residential','house','apartments','detached'].includes(properties.kind) }));
  });

  function build({ ring, height, levels, residential }, dusk) {
    const vertices = ring.map(point);
    const floors = levels || Math.max(1, Math.round(height / 3.2));
    const storey = height / floors;
    const winding = Math.sign(vertices.slice(1).reduce((a, [x,y], i) =>
      a + vertices[i][0] * y - vertices[i][1] * x, 0));
    for (let i = 1; i < vertices.length; i++) {
      const [x,y] = vertices[i-1];
      const dx = vertices[i][0] - x, dy = vertices[i][1] - y;
      const length = Math.hypot(dx, dy);
      if (length < 3) continue;
      const nx = winding * dy / length, ny = -winding * dx / length;
      part.rotation.z = Math.atan2(dy, dx);
      function box(t, offset, z, width, depth, h, tint) {
        if (mesh.count >= capacity) return;
        part.position.set(x + t*dx + offset*nx, y + t*dy + offset*ny, z);
        part.scale.set(width, depth, h);
        part.updateMatrix();
        mesh.setMatrixAt(mesh.count, part.matrix);
        mesh.setColorAt(mesh.count++, color.set(tint));
      }
      const bays = Math.max(1, Math.floor(length / 3.3));
      const balcony = residential && length > 7 && length < 32 && floors <= 6;
      box(.5, 0, height + .09, length, .32, .2, dusk ? '#897979' : '#faf1dc');
      for (let f = 0; f < floors; f++) {
        const base = f * storey;
        for (let b = 0; b < bays; b++) {
          const lit = dusk && Math.sin(x + y + f*13 + b*7) > .15;
          box((b+.5)/bays, .18, base + storey*.51, Math.min(1.95, length/bays*.53), .26,
            storey*.53, lit ? '#ffd990' : dusk ? '#25384c' : '#536a71');
        }
        if (f && balcony) {
          box(.5, .52, base, length*.86, 1.18, .2, dusk ? '#8e8285' : '#fff3da');
          box(.5, 1.05, base+.47, length*.86, .12, .8, dusk ? '#4d535f' : '#a2b3ad');
        }
      }
    }
  }

  return {
    id: 'facades', type: 'custom', renderingMode: '3d', visible: true, dusk: false,
    onAdd(_, gl) {
      this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl });
      this.renderer.autoClear = false;
      this.refresh = () => {
        mesh.count = 0;
        if (this.visible && map.getZoom() >= 16) {
          const [cx,cy] = point(map.getCenter());
          const distance = ({anchor:[x,y]}) => (x-cx)**2 + (y-cy)**2;
          const nearby = outlines.filter(o => distance(o) < 550**2).sort((a,b) => distance(a)-distance(b));
          for (const outline of nearby) {
            build(outline, this.dusk);
            if (mesh.count === capacity) break;
          }
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
        map.triggerRepaint();
      };
      map.on('moveend', this.refresh);
      this.refresh();
    },
    render(gl, args) {
      if (!mesh.count || map.getZoom() < 16 || !map.isSourceLoaded('blocks')) return;
      camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix).multiply(local);
      this.renderer.resetState();
      this.renderer.render(scene, camera);
    },
    onRemove() {
      map.off('moveend', this.refresh);
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
      this.renderer.dispose();
    },
  };
}
