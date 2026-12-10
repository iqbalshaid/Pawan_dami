/**
 * Open the print dialog of a jsPDF document (instead of downloading it). The PDF is loaded into a hidden frame and printed from there,
 * so no pop-up is needed. If the browser does not allow printing from the frame, the PDF opens in a new tab (print from its toolbar).
 */
export function printPdf(doc) {
  const url = doc.output('bloburl');
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  frame.src = url;
  frame.onload = () => {
    setTimeout(() => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch {
        window.open(url, '_blank');
      }
    }, 400);
  };
  document.body.appendChild(frame);
  setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 10 * 60 * 1000); // clean up later – the print dialog may still be open
}
