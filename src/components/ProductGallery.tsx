"use client";

import { useState } from "react";
import type { Product } from "@/db/products";
import { youtubeId } from "@/lib/youtube-id";
import { imagesForColor } from "@/lib/product-media";
import { Icon } from "./Icons";
import YoutubeVideo from "./YoutubeVideo";
import { optimized } from "@/lib/image";
import { usePhotoSwipe } from "./usePhotoSwipe";
import PhotoSwipePreview from "./PhotoSwipePreview";

type Slide = { type: "image"; src: string } | { type: "youtube"; id: string };

/**
 * Galeria da página do produto, como no Mercado Livre: miniaturas ao lado,
 * a foto inteira num quadro de tamanho fixo e, no computador, um quadrado
 * que segue o mouse e mostra a região ampliada numa janela ao lado.
 * No celular, as miniaturas ficam embaixo e não há zoom.
 */
export default function ProductGallery({ product, color }: { product: Product; color?: string | null }) {
  const slides: Slide[] = imagesForColor(product.images, color).map(i => ({ type: "image", src: i.src }));
  const video = youtubeId(product.youtubeUrl);
  if (video) slides.push({ type: "youtube", id: video });

  const [index, setIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const current = slides[index];
  const sizes = "(max-width: 760px) 100vw, 480px";
  const swipe = usePhotoSwipe(slides.length, direction => {
    setZoomed(false);
    setIndex(i => (i + direction + slides.length) % slides.length);
  });

  const adjacent = swipe.drag && slides[(index + swipe.drag.direction + slides.length) % slides.length];

  return (
    <div className="gallery">
      {slides.length > 1 && (
        <div className="gallery-thumbs">
          {slides.map((s, i) => (
            <button
              key={i}
              type="button"
              className={i === index ? "active" : ""}
              onMouseEnter={() => setIndex(i)}
              onClick={() => setIndex(i)}
              aria-label={s.type === "youtube" ? "Vídeo" : `Foto ${i + 1}`}
            >
              <img {...(s.type === "image" ? optimized(s.src, "64px") : { src: `https://i.ytimg.com/vi/${s.id}/default.jpg` })} alt="" />
              {s.type === "youtube" && <span className="gallery-play"><Icon name="play" /></span>}
            </button>
          ))}
        </div>
      )}

      <div className={`gallery-frame ${zoomed ? "is-zoomed" : ""}`} {...swipe.handlers}>
        {!current && <div className="gallery-empty">Sem foto</div>}
        {current?.type === "youtube" && (
          <YoutubeVideo id={current.id} aspect={product.videoAspect} title={`Vídeo: ${product.name}`} />
        )}
        {current?.type === "image" && (
          <div className="gallery-photo">
            <img
              {...optimized(current.src, sizes)}
              alt={product.name}
              onClick={() => setZoomed(value => !value)}
            />
            {swipe.drag && adjacent && (
              <PhotoSwipePreview drag={swipe.drag} current={optimized(current.src, sizes)}
                adjacent={adjacent.type === "image" ? optimized(adjacent.src, sizes) : { src: `https://i.ytimg.com/vi/${adjacent.id}/hqdefault.jpg` }} />
            )}
            <button className="gallery-zoom-toggle" type="button" onClick={() => setZoomed(value => !value)}>{zoomed ? "Fechar zoom" : "Ampliar"}</button>
          </div>
        )}
        {slides.length > 1 && (
          <div className="gallery-dots">
            {slides.map((_, i) => <button key={i} type="button" className={i === index ? "active" : ""} onClick={() => setIndex(i)} aria-label={`Ir para ${i + 1}`} />)}
          </div>
        )}
      </div>

    </div>
  );
}
