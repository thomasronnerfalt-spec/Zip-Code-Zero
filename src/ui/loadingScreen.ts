const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface LoadingScreen {
  step(i: number, detail?: string): void;
  fail(message: string, onRetry: () => void, onBack: () => void): void;
  remove(): void;
}

export function showLoadingScreen(root: HTMLElement, title: string, steps: string[]): LoadingScreen {
  const el = document.createElement("div");
  el.className = "screen loading";
  el.innerHTML = `
    <div class="card">
      <h2>${esc(title)}</h2>
      <ol class="steps">${steps.map((s) => `<li>${esc(s)}<small></small></li>`).join("")}</ol>
      <div class="error-box" hidden>
        <p class="error"></p>
        <button type="button" data-retry>Retry</button>
        <button type="button" data-back class="secondary">Back</button>
      </div>
    </div>
    <footer>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></footer>`;
  root.appendChild(el);
  const items = [...el.querySelectorAll<HTMLLIElement>(".steps li")];
  return {
    step(i, detail) {
      items.forEach((li, k) => {
        li.className = k < i ? "done" : k === i ? "active" : "";
        if (k === i && detail !== undefined) li.querySelector("small")!.textContent = detail;
      });
    },
    fail(message, onRetry, onBack) {
      const box = el.querySelector<HTMLElement>(".error-box")!;
      box.hidden = false;
      box.querySelector(".error")!.textContent = message;
      box.querySelector("[data-retry]")!.addEventListener("click", onRetry, { once: true });
      box.querySelector("[data-back]")!.addEventListener("click", onBack, { once: true });
      items.forEach((li) => li.classList.contains("active") && li.classList.add("failed"));
    },
    remove: () => el.remove(),
  };
}
