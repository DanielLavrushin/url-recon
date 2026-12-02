import { useState, useCallback } from "react";
import {
  Container,
  Typography,
  CssBaseline,
  ThemeProvider,
  TextField,
  Button,
  Paper,
  Chip,
  Alert,
  Stack,
  Box,
  Link,
  Tabs,
  Tab,
} from "@mui/material";
import GitHubIcon from "@mui/icons-material/GitHub";
import SearchIcon from "@mui/icons-material/Search";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import LinkIcon from "@mui/icons-material/Link";
import HistoryToggleOffIcon from "@mui/icons-material/HistoryToggleOff";

import { theme } from "./theme";
import { useJobManager } from "./hooks/useJobManager";
import { ScanProgress } from "./components/ScanProgress";
import { ResultsTable } from "./components/ResultsTable";
import { ExportDialog } from "./components/ExportDialog";
import { GgcTool, GGC_PATH } from "./components/GgcTool";

function App() {
  const [url, setUrl] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [tab, setTab] = useState(() =>
    globalThis.location.pathname === GGC_PATH ? 1 : 0
  );

  const {
    jobId,
    progress,
    result,
    error,
    isLoading,
    isExpired,
    jobUrl,
    startScan,
    clearJob,
  } = useJobManager();
  const [linkCopied, setLinkCopied] = useState(false);

  const handleCopyLink = useCallback(() => {
    if (jobUrl) {
      navigator.clipboard.writeText(jobUrl);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    }
  }, [jobUrl]);

  const handleScan = useCallback(async () => {
    if (!url.trim()) return;
    await startScan(url.trim());
  }, [url, startScan]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !isLoading) {
      handleScan();
    }
  };

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Container maxWidth="xl" sx={{ py: 4 }}>
        <Typography variant="h3" component="h1" gutterBottom align="center">
          URL Recon
        </Typography>
        <Typography
          variant="body1"
          color="text.secondary"
          align="center"
          sx={{ mb: 4 }}
        >
          Discover domains referenced in any webpage
        </Typography>

        <Tabs
          value={tab}
          onChange={(_, v) => {
            setTab(v);
            // GgcTool writes its own /ggc-decoder?host= URL when it becomes active.
            if (v === 0)
              globalThis.history.replaceState({}, "", jobId ? `/job/${jobId}` : "/");
          }}
          centered
          sx={{ mb: 3 }}
        >
          <Tab label="Domain scan" />
          <Tab label="GGC decoder" />
        </Tabs>
        <Box hidden={tab !== 0}>
          <Paper sx={{ p: 3, mb: 4 }}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                fullWidth
                label="Enter URL to scan"
                placeholder="https://example.com"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isLoading}
              />
              <Button
                variant="contained"
                onClick={handleScan}
                disabled={isLoading || !url.trim()}
                startIcon={<SearchIcon />}
                sx={{ minWidth: 120 }}
              >
                {isLoading ? "Scanning..." : "Scan"}
              </Button>
            </Stack>
            {jobId && (
              <Stack
                direction="row"
                alignItems="center"
                spacing={1}
                sx={{ mt: 1 }}
              >
                <Typography variant="caption" color="text.secondary">
                  Job ID: {jobId}
                </Typography>
                {jobUrl && (
                  <Button
                    size="small"
                    startIcon={<LinkIcon />}
                    onClick={handleCopyLink}
                    sx={{ textTransform: "none", minWidth: 0, fontSize: "0.75rem" }}
                  >
                    {linkCopied ? "Copied!" : "Copy link"}
                  </Button>
                )}
              </Stack>
            )}
          </Paper>

          {isLoading && progress && <ScanProgress progress={progress} />}

          {error && (
            <Alert severity="error" sx={{ mb: 4 }}>
              {error}
            </Alert>
          )}

          {isExpired && (
            <Alert
              severity="info"
              icon={<HistoryToggleOffIcon />}
              action={
                <Button color="inherit" size="small" onClick={clearJob}>
                  New Scan
                </Button>
              }
              sx={{ mb: 4 }}
            >
              Scan results are no longer available. Results expire after some time.
            </Alert>
          )}

          {result && (
            <>
              <Paper sx={{ p: 3, mb: 4 }}>
                <Box
                  sx={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                  }}
                >
                  <Box>
                    <Typography variant="h6" gutterBottom>
                      Results for {result.target_domain}
                    </Typography>
                    <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
                      <Chip
                        label={`Total: ${result.stats.total_domains}`}
                        color="primary"
                      />
                      <Chip
                        label={`External: ${result.stats.external_domains}`}
                        color="warning"
                      />
                      <Chip
                        label={`Internal: ${result.stats.internal_domains}`}
                        color="success"
                      />
                    </Stack>
                  </Box>
                  <Button
                    variant="outlined"
                    startIcon={<FileDownloadIcon />}
                    onClick={() => setExportOpen(true)}
                  >
                    Export
                  </Button>
                </Box>
              </Paper>

              <ResultsTable domains={result.domains} />

              <ExportDialog
                open={exportOpen}
                onClose={() => setExportOpen(false)}
                result={result}
              />
            </>
          )}
        </Box>
        <Box hidden={tab !== 1}>
          <GgcTool active={tab === 1} />
        </Box>
      </Container>
      <Box
        component="footer"
        sx={{
          py: 2,
          textAlign: "center",
          borderTop: 1,
          borderColor: "divider",
          mt: "auto",
        }}
      >
        <Link
          href="https://github.com/DanielLavrushin/url-recon"
          target="_blank"
          rel="noopener noreferrer"
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: 0.5,
            color: "text.secondary",
            textDecoration: "none",
            "&:hover": { color: "primary.main" },
          }}
        >
          <GitHubIcon fontSize="small" />
          by Daniel Lavrushin
        </Link>
      </Box>
    </ThemeProvider>
  );
}

export default App;
