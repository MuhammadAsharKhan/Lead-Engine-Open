const VARIANTS = {
  primary: 'bg-primary text-onPrimary hover:opacity-90',
  secondary: 'border border-line bg-surfaceAlt text-ink hover:opacity-90',
  ghost: 'text-ink hover:bg-surfaceAlt',
  danger: 'bg-danger text-onPrimary hover:opacity-90',
};

const SIZES = {
  sm: 'px-2.5 py-1.5 text-xs',
  md: 'px-3.5 py-2 text-sm',
  lg: 'px-4 py-2.5 text-base',
};

export function Button({ variant = 'primary', size = 'md', className = '', type = 'button', ...props }) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-md font-medium transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...props}
    />
  );
}
