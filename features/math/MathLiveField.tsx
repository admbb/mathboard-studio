import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

export interface MathLiveFieldHandle {
  insertSnippet(latex: string): void;
  focus(): void;
  getValue(): string;
}

export interface MathLiveFieldProps {
  value: string;
  onChange: (latex: string) => void;
  onSubmit?: () => void;
  onFail?: (msg: string) => void;
  ariaLabel?: string;
}

export function resolveLocalMathLiveFontsDir(): string {
  if (typeof document !== "undefined") {
    const hasMbBundle = document.querySelector(
      'script[src*="/assets/mb/"], link[href*="/assets/mb/"]',
    );
    if (hasMbBundle) return "/assets/mb/mathlive-fonts";
  }
  return "/mathlive-fonts";
}

const MathLiveField = forwardRef<MathLiveFieldHandle, MathLiveFieldProps>(
  function MathLiveField(
    { value, onChange, onSubmit, onFail, ariaLabel = "可视化数学公式输入框" },
    ref,
  ) {
    const hostRef = useRef<HTMLDivElement>(null);
    const mfRef = useRef<any>(null);
    const lastEmittedRef = useRef<string>(value);
    const [loading, setLoading] = useState(true);

    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const onSubmitRef = useRef(onSubmit);
    onSubmitRef.current = onSubmit;
    const onFailRef = useRef(onFail);
    onFailRef.current = onFail;

    useEffect(() => {
      let alive = true;
      import("mathlive")
        .then(({ MathfieldElement }) => {
          if (!alive || !hostRef.current) return;
          MathfieldElement.fontsDirectory = resolveLocalMathLiveFontsDir();
          MathfieldElement.soundsDirectory = null;
          const mf = new MathfieldElement();
          mf.mathVirtualKeyboardPolicy = "manual";
          mf.value = value || "";
          mf.setAttribute("aria-label", ariaLabel);
          mf.className = "mb-v2-mathfield";
          mf.addEventListener("input", () => {
            const next = mf.value;
            lastEmittedRef.current = next;
            onChangeRef.current(next);
          });
          mf.addEventListener("keydown", (e: KeyboardEvent) => {
            e.stopPropagation();
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              onSubmitRef.current?.();
            }
          });
          mf.addEventListener("keyup", (e: KeyboardEvent) => {
            e.stopPropagation();
          });
          mfRef.current = mf;
          hostRef.current.replaceChildren(mf);
          setLoading(false);
        })
        .catch(() => {
          setLoading(false);
          onFailRef.current?.("可视化公式控件加载失败，已保留 LaTeX 源码编辑");
        });
      return () => {
        alive = false;
        if (mfRef.current) {
          try {
            mfRef.current.remove();
          } catch {
            // Ignore cleanup failure
          }
          mfRef.current = null;
        }
      };
    }, []);

    useEffect(() => {
      const mf = mfRef.current;
      if (!mf) return;
      if (value !== lastEmittedRef.current && mf.value !== value) {
        lastEmittedRef.current = value;
        mf.setValue(value || "", { silenceNotifications: true });
      }
    }, [value]);

    useImperativeHandle(
      ref,
      () => ({
        insertSnippet(snippet: string) {
          const mf = mfRef.current;
          const clean = snippet.replace(/◻/g, "#?");
          if (mf && typeof mf.executeCommand === "function") {
            mf.focus();
            mf.executeCommand(["insert", clean, { focus: true }]);
            const next = mf.value;
            lastEmittedRef.current = next;
            onChangeRef.current(next);
          } else {
            const plain = snippet.replace(/◻/g, "");
            const next = (lastEmittedRef.current || "") + plain;
            onChangeRef.current(next);
          }
        },
        focus() {
          mfRef.current?.focus();
        },
        getValue() {
          return mfRef.current?.value ?? lastEmittedRef.current ?? "";
        },
      }),
      [],
    );

    return (
      <div
        className="mb-v2-ml-wrap"
        onKeyDown={(e) => e.stopPropagation()}
        onKeyUp={(e) => e.stopPropagation()}
      >
        {loading && (
          <span className="mb-v2-ml-loading">正在加载 MathLive 离线排版控件…</span>
        )}
        <div
          ref={hostRef}
          className="mb-v2-ml-host"
          style={loading ? { display: "none" } : undefined}
        />
      </div>
    );
  },
);

export default MathLiveField;
