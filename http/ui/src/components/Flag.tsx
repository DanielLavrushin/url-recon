import { Box } from "@mui/material";
import "flag-icons/css/flag-icons.min.css";
import { countryName } from "../utils/iata";

// SVG flag from flag-icons; the country name is its accessible name and hover text.
export function Flag({ cc }: Readonly<{ cc: string }>) {
  const name = countryName(cc);
  return (
    <Box
      component="span"
      role="img"
      aria-label={name}
      title={name}
      className={`fi fi-${cc.toLowerCase()}`}
      sx={{ mr: 0.5, borderRadius: 0.25, verticalAlign: "-0.1em" }}
    />
  );
}
