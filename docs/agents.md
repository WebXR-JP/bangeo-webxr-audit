# AIエージェントからの利用

[← READMEに戻る](../README.md)

[skills/bangeo-webxr-audit/SKILL.md](../skills/bangeo-webxr-audit/SKILL.md) は、検査、原因の確認、修正、再検査の手順をまとめたスキルです。同じディレクトリの [pitfalls.md](../skills/bangeo-webxr-audit/pitfalls.md) には、XRセッション固有の不具合の修正方法（修正前と修正後のコード）を記載しています。Claude Codeでは `.claude/skills/` に、Codexなどでは `.agents/skills/` に、ディレクトリごと複製して使用します。

AIエージェントには、`--json` を指定したときの出力を読み込ませてください。各指摘には、位置、理由、修正方法および自動修正の可否が含まれます。XRセッション固有の不具合の指摘には、さらに症状、原因、修正前と修正後のコード、検証の程度が含まれます（`checks[].pitfall`）。
