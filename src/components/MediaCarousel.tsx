"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import type { Product } from "@/db/products";
import { youtubeId } from "@/lib/youtube-id";
import { imagesForColor } from "@/lib/product-media";
import { Icon } from "./Icons";
import YoutubeVideo from "./YoutubeVideo";
import { optimized } from "@/lib/image";
import { usePhotoSwipe } from "./usePhotoSwipe";
import PhotoSwipePreview from "./PhotoSwipePreview";

type Slide = { type: "image"; src: string } | { type: "youtube"; id: string };

/** Fotos (da cor escolhida primeiro) e o vídeo do YouTube sempre por último. */
function slidesFor(p: Product, color?: string | null): Slide[] {
  const slides: Slide[] = imagesForColor(p.images, color).map(i => ({ type: "image", src: i.src }));
  const video = youtubeId(p.youtubeUrl);
  if (video) slides.push({ type: "youtube", id: video });
  return slides;
}

export default function MediaCarousel({ product, color, className = "", playVideo = false, imageLink, children }: {
  product: Product;
  /** Cor escolhida: mostra as fotos dessa variação primeiro. */
  color?: string | null;
  className?: string;
  /** true mostra os botões do vídeo (pausar, som); nos cards ele só toca, mudo. */
  playVideo?: boolean;
  imageLink?: ReactNode;
  children?: ReactNode;
}) {
  const slides = slidesFor(product, color);
  const [index, setIndex] = useState(0);
  const multi = slides.length > 1;
  const swipe = usePhotoSwipe(slides.length, direction => {
    setIndex(i => (i + direction + slides.length) % slides.length);
  });

  const sizes = "(max-width: 760px) 50vw, (max-width: 1220px) 25vw, 300px";
  const photo = (slide: Slide) => slide.type === "image"
    ? optimized(slide.src, sizes)
    : { src: `https://i.ytimg.com/vi/${slide.id}/hqdefault.jpg` };

  const go = (e: MouseEvent, i: number) => {
    e.preventDefault();
    e.stopPropagation();
    setIndex(((i % slides.length) + slides.length) % slides.length);
  };

  return (
    <div className={`product-image-wrap ${className}`.trim()} data-count={slides.length} {...swipe.handlers}>
      <div className="media-track" style={{ transform: `translateX(-${index * 100}%)` }}>
        {slides.map((s, i) => (
          <div className="media-slide" key={i}>
            {s.type === "image" && <img {...optimized(s.src, sizes)} alt={product.name} loading="lazy" />}
            {s.type === "image" && i === index && imageLink}
            {/* O vídeo só carrega quando a pessoa chega nele no carrossel. */}
            {s.type === "youtube" && (i === index
              ? <YoutubeVideo id={s.id} aspect={product.videoAspect} title={`Vídeo: ${product.name}`} controls={playVideo} />
              : <div className="video-cover">
                  <img src={`https://i.ytimg.com/vi/${s.id}/hqdefault.jpg`} alt={`Vídeo: ${product.name}`} loading="lazy" />
                  <span className="video-play" aria-hidden><Icon name="play" /></span>
                </div>)}
          </div>
        ))}
        {slides.length === 0 && <div className="media-slide media-empty">Sem foto</div>}
      </div>
      {swipe.drag && slides[index] && (
        <PhotoSwipePreview drag={swipe.drag} current={photo(slides[index])}
          adjacent={photo(slides[(index + swipe.drag.direction + slides.length) % slides.length])} />
      )}
      {multi && (
        <>
          <button className="media-nav prev" type="button" aria-label="Anterior" onClick={e => go(e, index - 1)}>‹</button>
          <button className="media-nav next" type="button" aria-label="Próxima" onClick={e => go(e, index + 1)}>›</button>
          <div className="media-dots">
            {slides.map((_, i) => (
              <span key={i} className={`dot ${i === index ? "active" : ""}`} onClick={e => go(e, i)} />
            ))}
          </div>
        </>
      )}
      {children}
    </div>
  );
}
