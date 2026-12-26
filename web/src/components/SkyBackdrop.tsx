import { useEffect, useRef } from "react";
import { SkyBackdropController } from "../lib/skyBackdrop";
import type { SkyState } from "../lib/types";

interface Props {
  onStateChange: (state: SkyState) => void;
  controllerRef: React.MutableRefObject<SkyBackdropController | null>;
}

export function SkyBackdrop({ onStateChange, controllerRef }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const ctrl = new SkyBackdropController(canvasRef.current, onStateChange);
    controllerRef.current = ctrl;
    return () => {
      ctrl.destroy();
      controllerRef.current = null;
    };
  }, [controllerRef, onStateChange]);

  return <canvas ref={canvasRef} className="sky-canvas" aria-hidden="true" />;
}
