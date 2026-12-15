import React from "react";

// This layer lives inside the viewport only. The PDF and scene keep their colors.
export function Desk({ api, rects }) {
  const { width, height, offsetLeft, offsetTop } = api.getAppState();
  const openings = rects
    .map(
      ({ left, top, width: w, height: h }) =>
        "M" +
        (left - offsetLeft) +
        " " +
        (top - offsetTop) +
        "h" +
        w +
        "v" +
        h +
        "h-" +
        w +
        "Z",
    )
    .join("");
  return (
    <svg width="100%" height="100%" aria-hidden="true" className="nw-mat">
      <path
        fillRule="evenodd"
        fill="currentColor"
        d={"M0 0H" + width + "V" + height + "H0Z" + openings}
      />
    </svg>
  );
}
export function Nib({ color, marker }) {
  return (
    <svg
      width="30"
      height="35"
      viewBox="0 0 30 35"
      aria-hidden="true"
      className="nw-nib"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeWidth="1.45"
      fill="var(--paper)"
    >
      {marker ? (
        <g>
          <path d="M9 14V7L21 3V14" fill={color} />
          <path d="M5 34V21L9 14H21L25 21V34" />
          <path d="M5 22H25V27H5Z" fill={color} stroke="none" />
          <path d="M9 14H21M5 21H25" />
        </g>
      ) : (
        <g>
          <path d="M12 11L15 2L18 11Z" fill={color} />
          <path d="M7 34V23L12 10H18L23 23V34" />
          <path d="M7 23H23V28H7Z" fill={color} stroke="none" />
          <path d="M7 23H23M15 10V17" />
          <circle cx="15" cy="17" r="1.25" fill="currentColor" />
        </g>
      )}
    </svg>
  );
}
