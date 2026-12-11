import type { ComponentProps, CSSProperties } from "react";
import type { PhotoDrag } from "./usePhotoSwipe";

type PreviewImage = Pick<ComponentProps<"img">, "src" | "srcSet" | "sizes">;

export default function PhotoSwipePreview({ drag, current, adjacent }: {
  drag: PhotoDrag;
  current: PreviewImage;
  adjacent: PreviewImage;
}) {
  const style = {
    "--photo-offset": `${drag.offset}px`,
    "--photo-side": `${drag.direction * 100}%`
  } as CSSProperties;

  return (
    <div className={`photo-swipe-preview${drag.settling ? " is-settling" : ""}`} style={style} aria-hidden="true">
      <img className="photo-swipe-current" {...current} alt="" />
      <img className="photo-swipe-adjacent" {...adjacent} alt="" />
    </div>
  );
}
