(function () {
  const page = document.body.dataset.legalPage;
  const copy = globalThis.LOCTIV_LEGAL_COPY?.[page];
  const content = document.querySelector("#legal-content");

  if (!copy || !content) {
    throw new Error("LOCTIV legal page content is unavailable.");
  }

  document.title = `${copy.title} | LOCTIV`;
  document.querySelector("#legal-title").textContent = copy.title;
  content.innerHTML = copy.html;
})();
