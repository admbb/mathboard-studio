import "./switch.css";
export default function Switch({ paper = false, busy = false }) {
  const local = paper
    ? new URLSearchParams(location.search).has("local")
    : location.hostname === "127.0.0.1";
  const labels = ["无限画布", "A4 笔记"];
  const change = (i) => {
    if (busy || i === Number(paper)) return;
    location.assign(
      i
        ? "http://192.168.100.82:5080/" + (local ? "?local" : "")
        : local
          ? "http://127.0.0.1:5000/"
          : "https://192.168.100.82:5443/",
    );
  };
  return (
    <div
      className="ms-switch"
      role="group"
      aria-label="工作模式"
      title={busy ? "请等待笔记保存" : undefined}
    >
      {labels.map((label, i) => (
        <button
          key={label}
          disabled={busy}
          aria-pressed={i === Number(paper)}
          onClick={() => change(i)}
        >
          {label}
        </button>
      ))}
      <select
        aria-label="工作模式"
        disabled={busy}
        value={Number(paper)}
        onChange={(e) => change(Number(e.target.value))}
      >
        {labels.map((label, i) => (
          <option value={i} key={label}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}
