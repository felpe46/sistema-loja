$ErrorActionPreference = 'Stop'
try {
  $reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
  $job = $reader.ReadToEnd() | ConvertFrom-Json
  if (!$job.queue -or $job.width -notin 58,80) { exit 21 }
  $queue = Get-Printer | Where-Object { $_.Name -eq $job.queue }
  if (!$queue -or $queue.PrinterStatus -match 'Offline|Paused|NotAvailable') { exit 20 }
  if ($queue.PortName -match '^(FILE:|PORTPROMPT:|NUL:)$' -or
      $queue.DriverName -match 'PDF|XPS|OneNote|Fax|L1250') { exit 21 }
  Add-Type -AssemblyName System.Drawing
  Add-Type -ReferencedAssemblies 'System.Drawing' -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Printing;

public static class ThermalReceipt
{
    public static PrintDocument Prepare(string queue, int widthMm, string name, string[] rows)
    {
        var doc = new PrintDocument();
        doc.PrinterSettings.PrinterName = queue;
        if (!doc.PrinterSettings.IsValid) { doc.Dispose(); return null; }
        doc.DocumentName = name;
        doc.PrintController = new StandardPrintController();
        doc.DefaultPageSettings.Landscape = false;
        doc.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);
        int paperWidth = (int)Math.Round(widthMm / 25.4 * 100);
        PaperSize form = doc.DefaultPageSettings.PaperSize;
        if (Math.Abs(form.Width - paperWidth) > 12)
        {
            form = null;
            foreach (PaperSize candidate in doc.PrinterSettings.PaperSizes)
                if (Math.Abs(candidate.Width - paperWidth) <= 12)
                {
                    form = candidate;
                    break;
                }
        }
        if (form == null) { doc.Dispose(); return null; }
        doc.DefaultPageSettings.PaperSize = form;
        int row = 0;
        doc.PrintPage += (sender, page) =>
        {
            using (var font = new Font("Arial", 9))
            {
                var area = page.PageSettings.PrintableArea;
                float width = Math.Min(area.Width, paperWidth - 18) - 12;
                float y = 6;
                while (row < rows.Length)
                {
                    string value = rows[row].Length == 0 ? " " : rows[row];
                    float height = page.Graphics.MeasureString(value, font, (int)width).Height + 2;
                    if (y + height > area.Height - 8 && y > 6) break;
                    page.Graphics.DrawString(value, font, Brushes.Black, new RectangleF(6, y, width, height));
                    y += height;
                    row++;
                }
                page.HasMorePages = row < rows.Length;
            }
        };
        return doc;
    }
}
'@
  $document = [ThermalReceipt]::Prepare($job.queue, $job.width, $job.document, [string[]]$job.rows)
  if (!$document) { exit 21 }
} catch {
  Write-Error -ErrorRecord $_ -ErrorAction Continue
  exit 21
}
try {
  $document.Print()
} catch {
  Write-Error -ErrorRecord $_ -ErrorAction Continue
  exit 22
} finally {
  $document.Dispose()
}
