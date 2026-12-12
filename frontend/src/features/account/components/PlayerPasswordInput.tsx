import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type PlayerPasswordInputProps = Omit<ComponentProps<typeof Input>, "type" | "id"> & {
  id: string;
  describedPassword?: string;
};

export function PlayerPasswordInput({
  id,
  disabled,
  describedPassword = "hasło",
  ...props
}: PlayerPasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const action = visible ? "Ukryj" : "Pokaż";
  const Icon = visible ? EyeOff : Eye;

  return (
    <div
      className="player-password-input"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setVisible(false);
      }}
    >
      <Input
        id={id}
        type={visible && !disabled ? "text" : "password"}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        disabled={disabled}
        {...props}
      />
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        aria-controls={id}
        aria-label={`${action} ${describedPassword}`}
        onClick={() => setVisible((previous) => !previous)}
      >
        <Icon aria-hidden="true" />
        {action}
      </Button>
    </div>
  );
}
