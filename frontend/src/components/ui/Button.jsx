const variants = {
  primary:
    "border border-[#a6843e] bg-[#a6843e] text-white shadow-[0_14px_28px_-18px_rgba(80,60,28,0.7)] hover:border-[#8a7036] hover:bg-[#8a7036] dark:border-[#d4b56e] dark:bg-[#d4b56e] dark:text-[#1c1916] dark:hover:border-[#e0c88f] dark:hover:bg-[#e0c88f]",
  secondary:
    "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:bg-slate-700",
  danger:
    "border border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-300 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:border-rose-700 dark:hover:bg-rose-950/60",
  ghost:
    "border border-transparent bg-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
};

const Button = ({
  type = "button",
  variant = "primary",
  className = "",
  ...props
}) => (
  <button
    type={type}
    className={`inline-flex items-center justify-center rounded-2xl px-4 py-2.5 text-sm font-semibold transition duration-200 disabled:cursor-not-allowed disabled:opacity-60 ${variants[variant]} ${className}`}
    {...props}
  />
);

export default Button;
