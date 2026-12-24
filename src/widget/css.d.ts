/** esbuild gives the widget its styles as text. */
declare module "*.css" {
  const text: string;
  export default text;
}
