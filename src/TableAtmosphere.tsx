'use client'

import { useEffect, useRef } from 'react'

type TableAtmosphereProps = {
  variant?: 'game' | 'lobby'
}

type FloatingTile = {
  color: number
  phase: number
  rotation: number
  scale: number
  x: number
  y: number
  z: number
}

export function TableAtmosphere({ variant = 'game' }: TableAtmosphereProps) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined

    let cancelled = false
    let cleanup: (() => void) | undefined

    void import('three').then((THREE) => {
      if (cancelled || !host.isConnected) return

      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 30)
      const preserveDrawingBuffer = new URLSearchParams(window.location.search).has('qaPixels')
      const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer,
      })
      const group = new THREE.Group()
      const timer = new THREE.Timer()
      const pointer = new THREE.Vector2()
      const targetPointer = new THREE.Vector2()
      const dummy = new THREE.Object3D()
      const tileCount = variant === 'lobby' ? 38 : 28
      const tileGeometry = new THREE.BoxGeometry(0.1, 0.1, 0.028)
      const tileMaterial = new THREE.MeshPhongMaterial({
        emissive: 0x15120d,
        emissiveIntensity: 0.42,
        opacity: 0.9,
        shininess: 72,
        specular: 0xf4d48d,
        transparent: true,
        vertexColors: true,
      })
      const tiles = new THREE.InstancedMesh(tileGeometry, tileMaterial, tileCount)
      const tilePalette = [0xb88a42, 0x2aa8c9, 0x6e9e4f, 0x8b63b4, 0xc7503c, 0xd59624]
      const tileData: FloatingTile[] = []
      let seed = variant === 'lobby' ? 413 : 971
      let visible = true

      function random() {
        seed = (seed * 16807) % 2147483647
        return (seed - 1) / 2147483646
      }

      for (let index = 0; index < tileCount; index += 1) {
        let x = random() * 6.8 - 3.4
        let y = random() * 4.1 - 2.05
        if (variant === 'game' && Math.abs(x) < 1.35 && Math.abs(y) < 0.82) {
          x += x < 0 ? -1.45 : 1.45
          y += y < 0 ? -0.62 : 0.62
        }
        tileData.push({
          color: tilePalette[index % tilePalette.length],
          phase: random() * Math.PI * 2,
          rotation: random() * Math.PI,
          scale: 0.45 + random() * 1.05,
          x,
          y,
          z: random() * 0.8 - 0.25,
        })
        tiles.setColorAt(index, new THREE.Color(tilePalette[index % tilePalette.length]))
      }
      tiles.instanceColor!.needsUpdate = true
      group.add(tiles)

      const dustCount = variant === 'lobby' ? 105 : 72
      const dustPositions = new Float32Array(dustCount * 3)
      for (let index = 0; index < dustCount; index += 1) {
        dustPositions[index * 3] = random() * 7.2 - 3.6
        dustPositions[index * 3 + 1] = random() * 4.4 - 2.2
        dustPositions[index * 3 + 2] = random() * 1.8 - 0.5
      }
      const dustGeometry = new THREE.BufferGeometry()
      dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3))
      const dustMaterial = new THREE.PointsMaterial({
        color: 0xf6d894,
        opacity: variant === 'lobby' ? 0.32 : 0.2,
        size: variant === 'lobby' ? 0.025 : 0.018,
        sizeAttenuation: true,
        transparent: true,
      })
      const dust = new THREE.Points(dustGeometry, dustMaterial)
      group.add(dust)
      scene.add(group)

      scene.add(new THREE.HemisphereLight(0xf5dfaa, 0x0e1817, 1.7))
      const keyLight = new THREE.DirectionalLight(0xffdf9c, 2.5)
      keyLight.position.set(-3, 4, 6)
      scene.add(keyLight)
      const rimLight = new THREE.PointLight(0x32b8d9, variant === 'lobby' ? 5 : 3, 8)
      rimLight.position.set(3.2, 0.8, 3)
      scene.add(rimLight)

      camera.position.z = variant === 'lobby' ? 5.4 : 5.8
      renderer.setClearColor(0x000000, 0)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 0.92
      renderer.domElement.className = 'table-atmosphere-canvas'
      host.appendChild(renderer.domElement)
      timer.connect(document)

      const resize = () => {
        const { width, height } = host.getBoundingClientRect()
        if (!width || !height) return
        renderer.setSize(width, height, false)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      }

      const onPointerMove = (event: PointerEvent) => {
        targetPointer.set(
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
        pointer.lerp(targetPointer, 0.035)
        camera.position.x = pointer.x * 0.13
        camera.position.y = pointer.y * 0.08
        camera.lookAt(0, 0, 0)

        tileData.forEach((tile, index) => {
          const drift = Math.sin(elapsed * 0.55 + tile.phase)
          dummy.position.set(
            tile.x + Math.cos(elapsed * 0.22 + tile.phase) * 0.035,
            tile.y + drift * 0.055,
            tile.z + Math.sin(elapsed * 0.34 + tile.phase) * 0.045,
          )
          dummy.rotation.set(
            tile.rotation + elapsed * 0.08,
            tile.rotation * 0.45 + elapsed * 0.11,
            Math.PI / 4 + drift * 0.17,
          )
          dummy.scale.setScalar(tile.scale)
          dummy.updateMatrix()
          tiles.setMatrixAt(index, dummy.matrix)
        })
        tiles.instanceMatrix.needsUpdate = true
        dust.rotation.z = elapsed * 0.008
        dust.position.y = Math.sin(elapsed * 0.14) * 0.025
        group.rotation.x = pointer.y * 0.012
        group.rotation.y = pointer.x * 0.016
        renderer.render(scene, camera)
      }
      render()

      cleanup = () => {
        window.cancelAnimationFrame(frame)
        window.removeEventListener('pointermove', onPointerMove)
        resizeObserver.disconnect()
        intersectionObserver.disconnect()
        timer.dispose()
        tileGeometry.dispose()
        tileMaterial.dispose()
        dustGeometry.dispose()
        dustMaterial.dispose()
        renderer.dispose()
        renderer.domElement.remove()
      }
    }).catch(() => {
      // CSS lighting remains as the graceful fallback when WebGL is unavailable.
    })

    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [variant])

  return <div ref={hostRef} className={`table-atmosphere atmosphere-${variant}`} aria-hidden="true" />
}
