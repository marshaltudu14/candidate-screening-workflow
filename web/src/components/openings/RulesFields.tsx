import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import type { FilterMode, Rules } from "@/lib/api/types";

const FILTERS = [["experience_mode", "Experience"], ["location_mode", "Location"], ["education_mode", "Education"]] as const;

export function RulesFields({ rules, error, onChange, onBlur }: {
  rules: Rules; error?: string; onChange: (rules: Rules) => void; onBlur: () => void;
}) {
  return (
    <Card title="Screening filters" description="Choose what decides the group and what is only shown.">
      <div className="grid gap-4 sm:grid-cols-3">
        {FILTERS.map(([key, label]) => (
          <Field key={key} label={label}>
            {(control) => (
              <select {...control} value={rules[key]} onChange={(e) => onChange({ ...rules, [key]: e.target.value as FilterMode })}>
                <option value="required">Must have</option>
                <option value="show">Only show it</option>
              </select>
            )}
          </Field>
        ))}
      </div>
      <Field
        label="Mark not matched below this share of must-have skills (%)"
        hint="Nobody is rejected for good. You can move anyone by hand."
        error={error}
      >
        {(control) => (
          <input {...control} type="number" min={0} max={100} onBlur={onBlur}
            value={Number.isNaN(rules.not_matched_below) ? "" : rules.not_matched_below}
            onChange={(e) => onChange({ ...rules, not_matched_below: e.target.valueAsNumber })} />
        )}
      </Field>
    </Card>
  );
}
