import { useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { Icon } from "./Icon";

export function Dropzone({ onFiles, accept, disabled = false, label = "Drop files or click to browse" }) {
  const inputRef = useRef(null);
  const [active, setActive] = useState(false);

  const handleFiles = (fileList) => {
    if (!fileList || fileList.length === 0 || disabled) return;
    onFiles?.(Array.from(fileList));
  };

  return (
    <div
      className={cn("dropzone", active && "dropzone--active", disabled && "dropzone--disabled")}
      onClick={() => !disabled && inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setActive(true);
      }}
      onDragLeave={() => setActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setActive(false);
        handleFiles(e.dataTransfer?.files);
      }}
      role="button"
      tabIndex={disabled ? -1 : 0}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !disabled && inputRef.current?.click()}
    >
      <Icon name="upload" size={20} />
      <span>{label}</span>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
