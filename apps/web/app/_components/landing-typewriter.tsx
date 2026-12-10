"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getReducedMotion() {
  return window.matchMedia(reducedMotionQuery).matches;
}

function getServerReducedMotion() {
  return true;
}

export function LandingTypewriter({ phrases }: { phrases: readonly string[] }) {
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    getServerReducedMotion,
  );
  const [displayedText, setDisplayedText] = useState("");

  useEffect(() => {
    if (reducedMotion) return;

    let phraseIndex = 0;
    let characterCount = 0;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout>;

    function tick() {
      const phrase = phrases[phraseIndex]!;
      characterCount += deleting ? -1 : 1;
      setDisplayedText(phrase.slice(0, characterCount));

      let delay = deleting ? 75 : 160;
      if (!deleting && characterCount === phrase.length) {
        deleting = true;
        delay = 2000;
      } else if (deleting && characterCount === 0) {
        deleting = false;
        phraseIndex = (phraseIndex + 1) % phrases.length;
        delay = 500;
      }
      timer = setTimeout(tick, delay);
    }

    timer = setTimeout(tick, 900);
    return () => clearTimeout(timer);
  }, [phrases, reducedMotion]);

  return (
    <span className="landing-typewriter">
      <span className="sr-only">{phrases[0]}</span>
      <span aria-hidden="true">
        <span className="landing-typewriter-text">{reducedMotion ? phrases[0] : displayedText}</span>
        {!reducedMotion && <span className="landing-typewriter-cursor" />}
      </span>
    </span>
  );
}
