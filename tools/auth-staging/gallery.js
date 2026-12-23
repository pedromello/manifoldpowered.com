import {
  createElement,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Gamepad2,
  FlaskConical,
  LockKeyhole,
} from "lucide";

export function icon(shape, size = 20) {
  return createElement(shape, {
    width: size,
    height: size,
    "stroke-width": 1.8,
    "aria-hidden": "true",
  });
}

export function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...children);
  return node;
}

function control(label, shape, onClick) {
  const btn = el("button", "gallery-control", icon(shape));
  btn.type = "button";
  btn.setAttribute("aria-label", label);
  btn.onclick = onClick;
  return btn;
}

export function gallery() {
  const container = document.querySelector(".gallery");
  const art = container.querySelector(".art");
  const controls = container.querySelector(".gallery-controls");
  document.querySelector(".environment").prepend(icon(FlaskConical, 15));
  document.querySelector("footer").prepend(icon(LockKeyhole, 15));

  const works = [
    { name: "Órbita", genre: "Exploração espacial" },
    { name: "Farol", genre: "Aventura costeira" },
  ];
  const caption = el("div", "caption");
  caption.setAttribute("aria-live", "polite");
  const index = el("span", "index");
  index.setAttribute("aria-hidden", "true");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let active = 0;
  // Navigation is manual so the reading and consent controls never move.
  function select(next) {
    active = (next + works.length) % works.length;
    container.dataset.scene = String(active);
    const { name, genre } = works[active];
    caption.replaceChildren(
      el("strong", null, name),
      el("span", null, icon(Gamepad2, 17), genre),
    );
    index.replaceChildren(
      el("b", null, "0" + (active + 1)),
      el("span", null, " / "),
      "02",
    );
  }
  const previous = control("Ilustração anterior", ChevronLeft, () =>
    select(active - 1),
  );
  const next = control("Próxima ilustração", ChevronRight, () =>
    select(active + 1),
  );
  controls.append(caption, index, previous, next);
  select(0);
  container.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      select(active + (e.key === "ArrowLeft" ? -1 : 1));
    }
  });
  let touch;
  container.addEventListener(
    "touchstart",
    (e) => {
      touch = e.touches.length === 1 ? e.touches[0] : null;
    },
    { passive: true },
  );
  container.addEventListener("touchend", (e) => {
    if (!touch) return;
    const dx = touch.clientX - e.changedTouches[0].clientX;
    const dy = touch.clientY - e.changedTouches[0].clientY;
    if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(dy))
      select(active + Math.sign(dx));
    touch = null;
  });
  const motion = control("Pausar movimento", Pause, () =>
    pause(!container.classList.contains("still")),
  );
  motion.classList.add("motion");
  container.append(motion);
  function pause(still) {
    container.classList.toggle("still", still);
    motion.replaceChildren(icon(still ? Play : Pause, 16));
    motion.setAttribute(
      "aria-label",
      still ? "Retomar movimento" : "Pausar movimento",
    );
    motion.hidden = reduced.matches;
    if (still) art.getAnimations().forEach((a) => a.cancel());
  }
  pause(reduced.matches);
  reduced.addEventListener("change", () => pause(reduced.matches));
  // Small pointer drift on desktop. The image has a safe inset for the motion.
  let frame;
  function drift(x, y) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (container.classList.contains("still")) return;
      art.animate(
        { translate: x + "px " + y + "px" },
        {
          duration: 680,
          fill: "forwards",
          easing: "cubic-bezier(.2,.65,.25,1)",
        },
      );
    });
  }
  container.onpointermove = (e) => {
    if (e.pointerType !== "mouse" || reduced.matches) return;
    const rect = container.getBoundingClientRect();
    drift(
      6 - (12 * (e.clientX - rect.left)) / rect.width,
      6 - (12 * (e.clientY - rect.top)) / rect.height,
    );
  };
  container.onpointerleave = () => drift(0, 0);
}
