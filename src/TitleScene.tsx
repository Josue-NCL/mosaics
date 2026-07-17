'use client'

import { useEffect, useRef } from 'react'

type TitleSceneProps = {
  active: boolean
}

type Shard = {
  angle: number
  color: number
  phase: number
  radius: number
  scale: number
  z: number
}

export function TitleScene({ active }: TitleSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined

    let cancelled = false
    let cleanup: (() => void) | undefined

    void import('three').then((THREE) => {
      if (cancelled || !host.isConnected) return

      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 30)
      const preserveDrawingBuffer = new URLSearchParams(window.location.search).has('qaPixels')
      const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer,
      })
      const timer = new THREE.Timer()
      const pointer = new THREE.Vector2()
      const pointerTarget = new THREE.Vector2()
      const root = new THREE.Group()
      const dummy = new THREE.Object3D()
      const shardCount = 70
      const shardGeometry = new THREE.BoxGeometry(0.075, 0.075, 0.025)
      const shardMaterial = new THREE.MeshPhongMaterial({
        emissive: 0x17110a,
        emissiveIntensity: 0.48,
        opacity: 0.92,
        shininess: 88,
        specular: 0xffdfa0,
        transparent: true,
        vertexColors: true,
      })
      const shards = new THREE.InstancedMesh(shardGeometry, shardMaterial, shardCount)
      const colors = [0x30bce0, 0x6fa64c, 0x8b63bd, 0xd4533d, 0xe4aa2a]
      const shardData: Shard[] = []
      let seed = 20260717
      let visible = true
      let pixelSignalCaptured = false

      function random() {
        seed = (seed * 16807) % 2147483647
        return (seed - 1) / 2147483646
      }

      for (let index = 0; index < shardCount; index += 1) {
        const color = colors[index % colors.length]
        shardData.push({
          angle: random() * Math.PI * 2,
          color,
          phase: random() * Math.PI * 2,
          radius: 1.35 + random() * 2.6,
          scale: 0.5 + random() * 1.15,
          z: random() * 1.2 - 0.55,
        })
        shards.setColorAt(index, new THREE.Color(color))
      }
      shards.instanceColor!.needsUpdate = true
      root.add(shards)

      const dustCount = 155
      const dustPositions = new Float32Array(dustCount * 3)
      for (let index = 0; index < dustCount; index += 1) {
        const angle = random() * Math.PI * 2
        const radius = Math.sqrt(random()) * 4.2
        dustPositions[index * 3] = Math.cos(angle) * radius
        dustPositions[index * 3 + 1] = Math.sin(angle) * radius * 0.58
        dustPositions[index * 3 + 2] = random() * 1.8 - 0.7
      }
      const dustGeometry = new THREE.BufferGeometry()
      dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3))
      const dustMaterial = new THREE.PointsMaterial({
        color: 0xf4ce78,
        opacity: 0.38,
        size: 0.024,
        sizeAttenuation: true,
        transparent: true,
      })
      const dust = new THREE.Points(dustGeometry, dustMaterial)
      root.add(dust)

      const ringMaterial = new THREE.MeshBasicMaterial({
        color: 0xe4b75d,
        opacity: active ? 0 : 0.08,
        side: THREE.DoubleSide,
        transparent: true,
      })
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.45, 1.48, 96), ringMaterial)
      ring.scale.y = 0.66
      ring.position.z = -0.25
      root.add(ring)
      scene.add(root)

      scene.add(new THREE.HemisphereLight(0xffe2a6, 0x071312, 1.65))
      const key = new THREE.DirectionalLight(0xffd88a, 3.2)
      key.position.set(-3, 4, 6)
      scene.add(key)
      const blueRim = new THREE.PointLight(0x29bce4, 5.5, 9)
      blueRim.position.set(3.2, 1.4, 3.5)
      scene.add(blueRim)
      const redRim = new THREE.PointLight(0xd84e3d, 3.4, 8)
      redRim.position.set(-3.4, -1.3, 2.6)
      scene.add(redRim)

      camera.position.z = 5.4
      renderer.setClearColor(0x000000, 0)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1
      renderer.domElement.className = 'title-scene-canvas'
      host.appendChild(renderer.domElement)
      timer.connect(document)

      const startedAt = performance.now()
      const resize = () => {
        const { width, height } = host.getBoundingClientRect()
        if (!width || !height) return
        renderer.setSize(width, height, false)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      }
      const onPointerMove = (event: PointerEvent) => {
        pointerTarget.set(
          (event.clientX / window.innerWidth - 0.5) * 2,
          (event.clientY / window.innerHeight - 0.5) * -2,
        )
      }
      const resizeObserver = new ResizeObserver(resize)
      const intersectionObserver = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting
      })
      resizeObserver.observe(host)
      intersectionObserver.observe(host)
      window.addEventListener('pointermove', onPointerMove, { passive: true })
      resize()

      let frame = 0
      const render = (timestamp?: number) => {
        frame = window.requestAnimationFrame(render)
        if (!visible || document.hidden) return

        timer.update(timestamp)
        const elapsed = timer.getElapsed()
        const progress = active ? Math.min(1, (performance.now() - startedAt) / 1100) : 0
        const eased = 1 - (1 - progress) ** 3
        pointer.lerp(pointerTarget, 0.035)
        camera.position.x = pointer.x * 0.11
        camera.position.y = pointer.y * 0.07
        camera.position.z = 5.4 - Math.sin(progress * Math.PI) * 0.22
        camera.lookAt(0, 0, 0)

        shardData.forEach((shard, index) => {
          const idleAngle = shard.angle + elapsed * (0.025 + (index % 4) * 0.006)
          const targetRadius = 1.68 + (index % 5) * 0.05
          const radius = active ? shard.radius + (targetRadius - shard.radius) * eased : shard.radius
          const pulse = Math.sin(elapsed * 0.65 + shard.phase) * 0.045
          dummy.position.set(
            Math.cos(idleAngle) * (radius + pulse),
            Math.sin(idleAngle) * (radius + pulse) * 0.62,
            shard.z * (1 - eased * 0.65),
          )
          dummy.rotation.set(
            shard.phase + elapsed * 0.08,
            shard.angle + elapsed * 0.1,
            Math.PI / 4 + idleAngle,
          )
          const lockPulse = active ? 1 + Math.sin(Math.min(1, progress) * Math.PI) * 0.45 : 1
          dummy.scale.setScalar(shard.scale * lockPulse)
          dummy.updateMatrix()
          shards.setMatrixAt(index, dummy.matrix)
        })
        shards.instanceMatrix.needsUpdate = true

        ring.rotation.z = elapsed * 0.03
        ringMaterial.opacity = active
          ? Math.max(0, Math.sin(Math.min(1, progress * 1.35) * Math.PI) * 0.72)
          : 0.08 + Math.sin(elapsed * 0.7) * 0.02
        ring.scale.x = active ? 0.72 + eased * 1.55 : 1
        ring.scale.y = (active ? 0.72 + eased * 1.55 : 1) * 0.66
        dust.rotation.z = elapsed * 0.009 + progress * 0.25
        dustMaterial.opacity = active ? 0.35 + Math.sin(progress * Math.PI) * 0.3 : 0.3
        root.rotation.x = pointer.y * 0.012
        root.rotation.y = pointer.x * 0.018
        renderer.render(scene, camera)
        if (preserveDrawingBuffer && !pixelSignalCaptured && elapsed > 0.1) {
          const context = renderer.getContext()
          const pixel = new Uint8Array(4)
          let litSamples = 0
          for (let y = 1; y <= 14; y += 1) {
            for (let x = 1; x <= 20; x += 1) {
              context.readPixels(
                Math.floor(context.drawingBufferWidth * x / 21),
                Math.floor(context.drawingBufferHeight * y / 15),
                1,
                1,
                context.RGBA,
                context.UNSIGNED_BYTE,
                pixel,
              )
              if (pixel[0] + pixel[1] + pixel[2] > 18 && pixel[3] > 0) litSamples += 1
            }
          }
          host.dataset.pixelSignal = String(litSamples)
          pixelSignalCaptured = true
        }
      }
      render()

      cleanup = () => {
        window.cancelAnimationFrame(frame)
        window.removeEventListener('pointermove', onPointerMove)
        resizeObserver.disconnect()
        intersectionObserver.disconnect()
        timer.dispose()
        shardGeometry.dispose()
        shardMaterial.dispose()
        dustGeometry.dispose()
        dustMaterial.dispose()
        ring.geometry.dispose()
        ringMaterial.dispose()
        renderer.dispose()
        renderer.domElement.remove()
        delete host.dataset.pixelSignal
      }
    }).catch(() => {
      // The DOM title composition remains complete if WebGL is unavailable.
    })

    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [active])

  return <div ref={hostRef} className="title-scene" aria-hidden="true" />
}
