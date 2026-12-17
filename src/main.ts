import { Editor, Plugin, PluginSettingTab, Setting } from "obsidian";
import { SlashSuggest } from "./slash";
import { insertTable, openTablePicker } from "./table";
import { codeLanguagePicker } from "./codelang-view";
import { handlePaste, PasteLinkMode } from "./pastelink-view";
import { commentExtension, toggleCommentIn } from "./comments-view";
import type { EditorView } from "@codemirror/view";
import { copyCodeExtension } from "./copycode";
import { registerCheckboxCycle } from "./checkbox";

interface SlashSettings {
  /** The "/" menu itself. */
  slashMenu: boolean;
  /** "Insert table…" in the editor's right-click menu. */
  tableInContextMenu: boolean;
  /** Language chip + dropdown on each code block. */
  codeLanguagePicker: boolean;
  /** Guess and fill in the language of code blocks you type or paste into. */
  autoDetectLanguage: boolean;
  /** Pasting a lone URL: ask (URL or page title), always the title, or plain URL. */
  pasteLinks: PasteLinkMode;
  /** Hide the %% of comments in Live Preview, even on the line you're editing. */
  hideCommentMarkers: boolean;
  /** Ctrl/Cmd+/ toggles a comment on and off, like VS Code. */
  commentToggle: boolean;
  /** Copying a code block (or one inline code span) leaves the ``` / backticks behind. */
  copyCodeClean: boolean;
  /** Clicking a task box cycles [ ] → [x] → [-] (cancelled) instead of toggling. */
  checkboxCycle: boolean;
}

const DEFAULT_SETTINGS: SlashSettings = {
  slashMenu: true,
  tableInContextMenu: true,
  codeLanguagePicker: true,
  autoDetectLanguage: true,
  pasteLinks: "ask",
  hideCommentMarkers: true,
  commentToggle: true,
  copyCodeClean: true,
  checkboxCycle: true,
};

/** What other plugins can call: `app.plugins.plugins.slashcommands.api`. */
export interface SlashCommandsApi {
  /** Open the table size picker, then insert the table into `editor`. */
  openTablePicker(editor: Editor): void;
  /** Insert a `cols` × `rows` table (first row is the header) at the cursor. */
  insertTable(editor: Editor, cols: number, rows: number): void;
}

export default class SlashCommandsPlugin extends Plugin {
  settings: SlashSettings = { ...DEFAULT_SETTINGS };

  api: SlashCommandsApi = {
    openTablePicker: (editor) => openTablePicker(this.app, editor),
    insertTable: (editor, cols, rows) => insertTable(editor, cols, rows),
  };

  async onload(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());

    // The "/" menu: headings, to-do, lists, toggle, quote, divider, callout, code, table, date.
    this.registerEditorSuggest(new SlashSuggest(this.app, () => this.settings.slashMenu));

    // Table size picker: command palette + editor right-click menu.
    this.addCommand({
      id: "insert-table",
      name: "Insert table…",
      editorCallback: (editor) => openTablePicker(this.app, editor),
    });
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        if (!this.settings.tableInContextMenu) return;
        menu.addItem((i) =>
          i.setTitle("Insert table…").setIcon("table").onClick(() => openTablePicker(this.app, editor))
        );
      })
    );

    // Language chip on each code block: pick a language instead of typing it after the backticks.
    this.registerEditorExtension(codeLanguagePicker(
        this.app,
        () => this.settings.codeLanguagePicker,
        () => this.settings.autoDetectLanguage
      ));

    // %% comments: hidden markers + a Ctrl+/ that toggles both ways.
    this.registerEditorExtension(commentExtension(() => this.settings.hideCommentMarkers));
    this.takeOverToggleComment();

    // Copy code without its fences / backticks.
    this.registerEditorExtension(copyCodeExtension(() => this.settings.copyCodeClean));

    // Task boxes: blank → done → cancelled.
    registerCheckboxCycle(this, () => this.settings.checkboxCycle);

    // Paste a URL → keep it, or turn it into [Page title](url).
    this.registerEvent(
      this.app.workspace.on("editor-paste", (evt, editor) => handlePaste(this.app, evt, editor, this.settings.pasteLinks))
    );

    this.addSettingTab(new SlashSettingTab(this));
  }

  /**
   * Point Obsidian's own "Toggle comment" (Ctrl/Cmd+/, or whatever it's bound
   * to) at our both-ways toggle while the setting is on. Restored on unload.
   */
  private takeOverToggleComment(): void {
    type Cmd = { editorCallback?: (editor: Editor, ctx: unknown) => unknown };
    const commands = (this.app as unknown as { commands?: { commands?: Record<string, Cmd> } }).commands;
    const cmd = commands?.commands?.["editor:toggle-comments"];
    const original = cmd?.editorCallback;
    if (!cmd || !original) return;
    cmd.editorCallback = (editor, ctx) => {
      const cm = (editor as Editor & { cm?: EditorView }).cm;
      if (this.settings.commentToggle && cm) return toggleCommentIn(cm);
      return original.call(cmd, editor, ctx);
    };
    this.register(() => {
      cmd.editorCallback = original;
    });
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}

class SlashSettingTab extends PluginSettingTab {
  constructor(private plugin: SlashCommandsPlugin) {
    super(plugin.app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Slash menu")
      .setDesc(
        "Type / at the start of a line (or after a space) for a menu of blocks, then keep typing to filter: " +
          "/h1 /h2 /h3, /todo, /bullet, /num, /toggle, /quote, /divider, /callout, /code, /table (or /table 4x6), /date. " +
          "Turn this off if you use Obsidian's core Slash commands plugin — the two would both open."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.slashMenu).onChange(async (v) => {
          this.plugin.settings.slashMenu = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("“Insert table…” in the right-click menu")
      .setDesc("Adds the table size picker to the editor's context menu. The command palette entry stays either way.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.tableInContextMenu).onChange(async (v) => {
          this.plugin.settings.tableInContextMenu = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Code block language picker")
      .setDesc(
        "Shows the language on each code block's first line; click it to pick one from a searchable list " +
          "instead of typing it after the backticks. Choosing a language just writes it after the ``` for you."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.codeLanguagePicker).onChange(async (v) => {
          this.plugin.settings.codeLanguagePicker = v;
          await this.plugin.saveSettings();
          this.plugin.app.workspace.updateOptions(); // redraw open editors now
        })
      );

    new Setting(containerEl)
      .setName("Detect code block language")
      .setDesc(
        "Like VS Code: when you type or paste code into a block with no language, it guesses one and writes it " +
          "after the ``` for you. Only blocks you're editing; opening a note never changes it. Ctrl/Cmd+Z takes a " +
          "guess back, and picking Plain text keeps a block plain. Needs the language picker on."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.autoDetectLanguage).onChange(async (v) => {
          this.plugin.settings.autoDetectLanguage = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Pasted links")
      .setDesc(
        "When you paste a lone URL. Ask: a small menu offers Keep URL or Page title. " +
          "Page title fetches the page and writes [Its title](url). Only the page you pasted is contacted, " +
          "and only when a title is wanted. Code, inline code, frontmatter and hand-written links are left alone."
      )
      .addDropdown((d) =>
        d
          .addOptions({ ask: "Ask each time", title: "Always page title", url: "Always keep URL" })
          .setValue(this.plugin.settings.pasteLinks)
          .onChange(async (v) => {
            this.plugin.settings.pasteLinks = v as PasteLinkMode;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Hide comment markers")
      .setDesc(
        "In Live Preview, hide the %% around comments, even on the line you're editing. The cursor jumps over " +
          "the hidden markers and Backspace removes a whole %% at once. Source mode always shows them."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.hideCommentMarkers).onChange(async (v) => {
          this.plugin.settings.hideCommentMarkers = v;
          await this.plugin.saveSettings();
          this.plugin.app.workspace.updateOptions(); // redraw open editors now
        })
      );

    new Setting(containerEl)
      .setName("Ctrl/Cmd+/ toggles comments")
      .setDesc(
        "Like VS Code: press once to comment, again to uncomment. With just a cursor it comments the line " +
          "(list and quote markers stay outside); inside a comment it removes that comment's %%. " +
          "Off = Obsidian's own Ctrl+/, which only adds markers."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.commentToggle).onChange(async (v) => {
          this.plugin.settings.commentToggle = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Checkbox: blank → done → cancelled")
      .setDesc(
        "Clicking a task box goes [ ] → [x] → [-] → [ ] instead of just toggling; [-] shows as a cross. " +
          "Custom marks like [/] or [>] keep Obsidian's own behaviour."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.checkboxCycle).onChange(async (v) => {
          this.plugin.settings.checkboxCycle = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Copy code without backticks")
      .setDesc(
        "Copying a code block leaves out its ``` fence lines (and any > callout prefix); copying exactly one " +
          "inline `code` span leaves out the backticks. Copying more than that (prose around the code) keeps the markdown."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.copyCodeClean).onChange(async (v) => {
          this.plugin.settings.copyCodeClean = v;
          await this.plugin.saveSettings();
        })
      );

    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "The slash menu stays quiet inside code blocks, inline code and frontmatter, and never opens in URLs, “and/or” or fractions. The date block inserts today as dd/mm/yyyy.",
    });
  }
}
