import React, { useEffect, useRef, useState } from 'react';
import { getOptimizedImageUrl } from '@/utils/media';
import { ResponsivePicture } from '@/components/ResponsivePicture';

interface PpfInteractiveSurfaceProps {
  imageSrc: string;
  isHovered?: boolean;
  pointerPos?: { x: number; y: number };
  velocity?: number;
}

function isInitialPpfWebglEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    hardwareConcurrency?: number;
    connection?: { saveData?: boolean };
  };
  if (nav.connection?.saveData) return false;
  if (
    window.innerWidth < 768 &&
    ((typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 3) ||
      (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2))
  ) {
    return false;
  }
  return true;
}

export const PpfInteractiveSurface: React.FC<PpfInteractiveSurfaceProps> = ({
  imageSrc,
  isHovered,
  pointerPos,
  velocity,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const posterImgRef = useRef<HTMLImageElement | null>(null);
  const [webglSupported, setWebglSupported] = useState<boolean>(isInitialPpfWebglEnabled);

  // Shader refs for 60fps performance without React re-renders
  const mouseRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const velocityRef = useRef<number>(0);
  const isHoveredRef = useRef<boolean>(false);

  useEffect(() => {
    if (pointerPos) mouseRef.current = pointerPos;
    if (velocity !== undefined) velocityRef.current = velocity;
    if (isHovered !== undefined) isHoveredRef.current = isHovered;
  }, [pointerPos, velocity, isHovered]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const nav = navigator as Navigator & {
      deviceMemory?: number;
      hardwareConcurrency?: number;
      connection?: { saveData?: boolean };
    };
    const isLowPowerDevice =
      Boolean(nav.connection?.saveData) ||
      (window.innerWidth < 768 &&
        ((typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 3) ||
          (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2)));

    if (isLowPowerDevice) {
      setWebglSupported(false);
      return;
    }

    const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mqReduced.matches) {
      setWebglSupported(false);
      return;
    }

    const container = canvas.parentElement;
    let isDisposedOrLost = false;
    let isVisible = false;
    let isRunning = false;
    let animationFrameId = 0;
    let cleanupWebGl: (() => void) | null = null;
    let wakeWebGl: (() => void) | null = null;

    const initWebGl = () => {
      if (cleanupWebGl || isDisposedOrLost) return;

      const gl = canvas.getContext('webgl') || (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
      if (!gl) {
        setWebglSupported(false);
        return;
      }

    // VERTEX SHADER
    const vsSource = `
      attribute vec2 a_position;
      attribute vec2 a_texCoord;
      varying vec2 v_texCoord;
      void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
        v_texCoord = a_texCoord;
      }
    `;

    // FRAGMENT SHADER (FULL-VIEWPORT PPF OPTICAL REFRACTION & SPECULAR SHADOW SHADER)
    const fsSource = `
      precision mediump float;
      uniform sampler2D u_image;
      uniform vec2 u_resolution;
      uniform vec2 u_mouse;
      uniform float u_velocity;
      uniform float u_time;
      uniform float u_hover;
      varying vec2 v_texCoord;

      void main() {
        vec2 uv = v_texCoord;
        
        // Aspect ratio correction
        vec2 aspectUV = uv;
        aspectUV.x *= (u_resolution.x / u_resolution.y);
        vec2 aspectMouse = u_mouse;
        aspectMouse.x *= (u_resolution.x / u_resolution.y);

        // Distance from pointer
        float dist = distance(aspectUV, aspectMouse);

        // Optical PPF clear-film wave refraction
        float ripple = sin(dist * 32.0 - u_time * 3.5) * exp(-dist * 5.5) * (0.008 + u_velocity * 0.025) * u_hover;
        
        // Refracted UV sampling
        vec2 dir = normalize(aspectUV - aspectMouse + vec2(0.0001));
        vec2 distortedUV = uv + dir * ripple;
        distortedUV = clamp(distortedUV, 0.0, 1.0);

        // Base image texture
        vec4 color = texture2D(u_image, distortedUV);

        // Soft specular light streak moving across clearcoat
        float specular = exp(-dist * 9.0) * (0.08 + u_velocity * 0.25) * u_hover;
        vec3 specularColor = vec3(1.0, 0.96, 0.92) * specular;

        // Subtle dark vignette near viewport edges
        float vignette = 1.0 - length(uv - 0.5) * 0.45;
        color.rgb *= vignette;

        // Add specular light
        color.rgb += specularColor;

        gl_FragColor = color;
      }
    `;

    function createShader(glCtx: WebGLRenderingContext, type: number, source: string) {
      const shader = glCtx.createShader(type);
      if (!shader) return null;
      glCtx.shaderSource(shader, source);
      glCtx.compileShader(shader);
      if (!glCtx.getShaderParameter(shader, glCtx.COMPILE_STATUS)) {
        console.warn('Shader compile error:', glCtx.getShaderInfoLog(shader));
        glCtx.deleteShader(shader);
        return null;
      }
      return shader;
    }

    const vertShader = createShader(gl, gl.VERTEX_SHADER, vsSource);
    const fragShader = createShader(gl, gl.FRAGMENT_SHADER, fsSource);
    if (!vertShader || !fragShader) {
      if (vertShader) gl.deleteShader(vertShader);
      if (fragShader) gl.deleteShader(fragShader);
      setWebglSupported(false);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vertShader);
      gl.deleteShader(fragShader);
      setWebglSupported(false);
      return;
    }
    gl.attachShader(program, vertShader);
    gl.attachShader(program, fragShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteShader(vertShader);
      gl.deleteShader(fragShader);
      gl.deleteProgram(program);
      setWebglSupported(false);
      return;
    }

    gl.useProgram(program);

    const positionLoc = gl.getAttribLocation(program, 'a_position');
    const texCoordLoc = gl.getAttribLocation(program, 'a_texCoord');
    const resolutionLoc = gl.getUniformLocation(program, 'u_resolution');
    const mouseLoc = gl.getUniformLocation(program, 'u_mouse');
    const velocityLoc = gl.getUniformLocation(program, 'u_velocity');
    const timeLoc = gl.getUniformLocation(program, 'u_time');
    const hoverLoc = gl.getUniformLocation(program, 'u_hover');

    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([
        -1, -1,
         1, -1,
        -1,  1,
        -1,  1,
         1, -1,
         1,  1,
      ]),
      gl.STATIC_DRAW
    );

    const texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([
        0, 1,
        1, 1,
        0, 0,
        0, 0,
        1, 1,
        1, 0,
      ]),
      gl.STATIC_DRAW
    );

    const texture = gl.createTexture();
    let imageRequested = false;
    let imageLoaded = false;
    let fallbackImg: HTMLImageElement | null = null;

    // Direct pointer event listeners on the container to prevent React rerenders
    let lastTime = 0;
    let lastPos = { x: 0.5, y: 0.5 };
    let hoverValue = 0;
    let currentMouse = { x: 0.5, y: 0.5 };
    let stageW = container?.clientWidth || window.innerWidth;
    let stageH = container?.clientHeight || window.innerHeight;

    const ro =
      container && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            const box = entries[0]?.contentRect;
            if (box) {
              stageW = box.width;
              stageH = box.height;
            }
          })
        : null;
    if (ro && container) {
      ro.observe(container);
    }

    const wakeLoop = () => {
      if (!isDisposedOrLost && isVisible && !isRunning && !mqReduced.matches && !document.hidden) {
        isRunning = true;
        animationFrameId = requestAnimationFrame(render);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      mouseRef.current = { x, y };

      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      const dx = x - lastPos.x;
      const dy = y - lastPos.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      velocityRef.current = Math.min(1.0, velocityRef.current * 0.9 + (dist / dt) * 10.0);
      lastPos = { x, y };
      lastTime = now;
      wakeLoop();
    };

    const handlePointerEnter = () => {
      isHoveredRef.current = true;
      wakeLoop();
    };

    const handlePointerLeave = () => {
      isHoveredRef.current = false;
    };

    if (container) {
      container.addEventListener('pointermove', handlePointerMove, { passive: true });
      container.addEventListener('pointerenter', handlePointerEnter);
      container.addEventListener('pointerleave', handlePointerLeave);
    }

    const render = (time: number) => {
      if (isDisposedOrLost || !isVisible || document.hidden || mqReduced.matches) {
        isRunning = false;
        return;
      }

      if (stageW > 0 && stageH > 0) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const width = Math.round(stageW * dpr);
        const height = Math.round(stageH * dpr);
        if (width > 0 && height > 0 && (canvas.width !== width || canvas.height !== height)) {
          canvas.width = width;
          canvas.height = height;
          gl.viewport(0, 0, width, height);
        }
      }

      currentMouse.x += (mouseRef.current.x - currentMouse.x) * 0.08;
      currentMouse.y += (mouseRef.current.y - currentMouse.y) * 0.08;
      velocityRef.current *= 0.92;

      const targetHover = isHoveredRef.current ? 1.0 : 0.0;
      hoverValue += (targetHover - hoverValue) * 0.05;

      if (imageLoaded) {
        gl.useProgram(program);

        gl.uniform2f(resolutionLoc, canvas.width, canvas.height);
        gl.uniform2f(mouseLoc, currentMouse.x, currentMouse.y);
        gl.uniform1f(velocityLoc, velocityRef.current);
        gl.uniform1f(timeLoc, time * 0.001);
        gl.uniform1f(hoverLoc, hoverValue);

        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
        gl.enableVertexAttribArray(positionLoc);
        gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
        gl.enableVertexAttribArray(texCoordLoc);
        gl.vertexAttribPointer(texCoordLoc, 2, gl.FLOAT, false, 0, 0);

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      const settled =
        imageLoaded &&
        !isHoveredRef.current &&
        hoverValue < 0.003 &&
        velocityRef.current < 0.003 &&
        Math.abs(mouseRef.current.x - currentMouse.x) < 0.002 &&
        Math.abs(mouseRef.current.y - currentMouse.y) < 0.002;

      if (settled) {
        isRunning = false;
        return;
      }

      isRunning = true;
      animationFrameId = requestAnimationFrame(render);
    };

    const uploadTexture = (sourceEl: HTMLImageElement) => {
      if (isDisposedOrLost || sourceEl.naturalWidth === 0) return;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceEl);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      imageLoaded = true;
      wakeLoop();
    };

    const primaryImg = posterImgRef.current;
    const onPrimaryLoad = () => {
      if (primaryImg) uploadTexture(primaryImg);
    };
    const onPrimaryError = () => {
      fallbackImg = new Image();
      fallbackImg.crossOrigin = 'anonymous';
      fallbackImg.onload = () => {
        if (fallbackImg) uploadTexture(fallbackImg);
      };
      fallbackImg.src = getOptimizedImageUrl(imageSrc, 1200);
    };

    const startTextureLoadIfNeeded = () => {
      if (imageRequested) return;
      imageRequested = true;
      if (primaryImg) {
        if (primaryImg.complete) {
          if (primaryImg.naturalWidth > 0) {
            uploadTexture(primaryImg);
          } else {
            onPrimaryError();
          }
        } else {
          primaryImg.addEventListener('load', onPrimaryLoad, { once: true });
          primaryImg.addEventListener('error', onPrimaryError, { once: true });
        }
      } else {
        onPrimaryError();
      }
    };

    const detachListeners = () => {
      document.removeEventListener('visibilitychange', onVisibilityOrMotion);
      mqReduced.removeEventListener('change', onVisibilityOrMotion);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      if (container) {
        container.removeEventListener('pointermove', handlePointerMove);
        container.removeEventListener('pointerenter', handlePointerEnter);
        container.removeEventListener('pointerleave', handlePointerLeave);
      }
    };

    const onVisibilityOrMotion = () => {
      if (mqReduced.matches) {
        isDisposedOrLost = true;
        isVisible = false;
        isRunning = false;
        cancelAnimationFrame(animationFrameId);
        detachListeners();
        setWebglSupported(false);
        return;
      }
      if (!document.hidden && isVisible) {
        wakeLoop();
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      isDisposedOrLost = true;
      isRunning = false;
      cancelAnimationFrame(animationFrameId);
      detachListeners();
      setWebglSupported(false);
    };

    document.addEventListener('visibilitychange', onVisibilityOrMotion);
    mqReduced.addEventListener('change', onVisibilityOrMotion);
    canvas.addEventListener('webglcontextlost', onContextLost);

    wakeWebGl = () => {
      startTextureLoadIfNeeded();
      wakeLoop();
    };

    cleanupWebGl = () => {
      ro?.disconnect();
      if (primaryImg) {
        primaryImg.removeEventListener('load', onPrimaryLoad);
        primaryImg.removeEventListener('error', onPrimaryError);
      }
      if (fallbackImg) {
        fallbackImg.onload = null;
      }
      detachListeners();
      gl.deleteTexture(texture);
      gl.deleteBuffer(positionBuffer);
      gl.deleteBuffer(texCoordBuffer);
      gl.deleteShader(vertShader);
      gl.deleteShader(fragShader);
      gl.deleteProgram(program);
    };

    wakeWebGl();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          isVisible = entry.isIntersecting;
          if (isVisible) {
            if (!cleanupWebGl) {
              initWebGl();
            } else {
              wakeWebGl?.();
            }
          }
        });
      },
      { rootMargin: '550px 0px', threshold: 0.01 }
    );

    observer.observe(canvas);

    return () => {
      isDisposedOrLost = true;
      cancelAnimationFrame(animationFrameId);
      observer.disconnect();
      cleanupWebGl?.();
    };
  }, [imageSrc]);

  if (!webglSupported) {
    return (
      <ResponsivePicture
        src={imageSrc}
        alt=""
        aria-hidden="true"
        sizes="(max-width: 768px) 95vw, 55vw"
        loading="lazy"
        decoding="async"
        className="absolute inset-0 w-full h-full object-cover block pointer-events-none z-0 opacity-65"
      />
    );
  }

  return (
    <>
      <ResponsivePicture
        ref={posterImgRef}
        src={imageSrc}
        alt=""
        aria-hidden="true"
        sizes="(max-width: 768px) 95vw, 55vw"
        loading="lazy"
        decoding="async"
        className="absolute inset-0 w-full h-full object-cover block pointer-events-none z-0 opacity-65"
      />
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full object-cover block pointer-events-none z-0" />
    </>
  );
};
