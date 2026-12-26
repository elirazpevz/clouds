import { useEffect, useRef } from "react";
import { drawPatternSwatch } from "../lib/patterns";

interface Props {
  classId: number;
  className?: string;
  size?: number;
}

export function PatternSwatch({ classId, className, size = 32 }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (ref.current) {
      drawPatternSwatch(ref.current, classId);
    }
  }, [classId]);

  return <canvas ref={ref} width={size} height={size} className={className} />;
}
