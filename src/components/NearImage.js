import { useEffect, useRef, useState } from 'react';
import { imageSrc } from '../lib/imageUrl';

const NEAR = '400px 0px';

// The margin only counts for the element that actually scrolls.
function scroller(el) {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/** A list image that downloads only when it's about to be on screen.
 *  (loading="lazy" starts up to 3,000px early, which is most of a list.) */
export default function NearImage({ src, alt = '', ...rest }) {
  const ref = useRef(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near) return undefined;
    const io = new IntersectionObserver((seen) => { if (seen.some(e => e.isIntersecting)) setNear(true); },
      { root: scroller(ref.current), rootMargin: NEAR });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near]);
  return <img ref={ref} src={near ? imageSrc(src) : undefined} alt={alt} decoding="async" {...rest} />;
}
