import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "./select";
import type { SelectOption } from "./search-select";
import "./search-select.css";

type FieldOption<T extends string> = SelectOption & { value: T; group?: string };
type Props<T extends string> = {
  id?: string;
  label?: string;
  value: T;
  disabled?: boolean;
  options: readonly FieldOption<T>[];
  onChange: (value: T) => void;
};

// Radix reserves the empty string for clearing the selection.
const encode = (value: string) => "option:" + value;
export function FieldSelect<T extends string>({
  id,
  label,
  value,
  disabled,
  options,
  onChange,
}: Props<T>) {
  const groups = new Map<string | undefined, FieldOption<T>[]>();
  for (const option of options) {
    const members = groups.get(option.group);
    if (members) members.push(option);
    else groups.set(option.group, [option]);
  }
  return (
    <Select
      value={encode(value)}
      disabled={disabled}
      onValueChange={(key) => {
        const option = options.find((item) => encode(item.value) === key);
        if (option) onChange(option.value);
      }}
    >
      <SelectTrigger id={id} aria-label={label} className="field-select" value={value}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {Array.from(groups, ([group, items]) => (
          <SelectGroup key={group ?? ""}>
            {group && <SelectLabel>{group}</SelectLabel>}
            {items.map((item) => (
              <SelectItem key={item.value} value={encode(item.value)}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
