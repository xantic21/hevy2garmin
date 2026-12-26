/** A settings card with one row of equal radio choices that stacks when the row would be too narrow. */
export function ChoiceCard({ name, title, hint, choices, value, onChoose }: {
  name: string;
  title: string;
  hint: string;
  choices: readonly (readonly [string, string])[];
  value: string;
  onChoose: (value: string) => void;
}) {
  return (
    <fieldset className="oui-card mb-8 min-w-0 @container">
      <legend className="sr-only">{title}</legend>
      <h2 className="t-title text-text" aria-hidden="true">{title}</h2>
      <p className="mt-1 text-sm text-text-secondary">{hint}</p>
      {/* Three equal columns or one: never two and one left over. */}
      <div className="mt-2 grid grid-cols-1 gap-2 @[26rem]:grid-cols-3">
        {choices.map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-base text-text">
            <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChoose(key)} className="accent-teal" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
