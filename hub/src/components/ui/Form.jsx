import { cn } from "../../lib/cn";

export function Form({ onSubmit, className, children, ...rest }) {
  return (
    <form
      className={cn("form", className)}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.(e);
      }}
      {...rest}
    >
      {children}
    </form>
  );
}

Form.Row = function FormRow({ children, className }) {
  return <div className={cn("form__row", className)}>{children}</div>;
};

Form.Actions = function FormActions({ children, className }) {
  return <div className={cn("form__actions", className)}>{children}</div>;
};
