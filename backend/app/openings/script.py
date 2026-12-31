"""What the agent says. The first three lines are fixed; recruiters cannot edit them."""

FIXED = {
    "en": (
        "Hello, this is an AI assistant calling on behalf of {company}.",
        "Am I speaking with {name}?",
        "Is now a good time to talk about the {title} role?",
    ),
    "hi": (
        "नमस्ते, मैं एक AI सहायक हूँ और {company} की ओर से कॉल कर रही हूँ।",
        "क्या मेरी बात {name} से हो रही है?",
        "क्या {title} पद के बारे में बात करने के लिए अभी सही समय है?",
    ),
}
SAMPLE_NAME = {"en": "Priya Sharma", "hi": "प्रिया शर्मा"}
NO_NAME = {"en": "the person who applied", "hi": "आवेदक"}


def fixed_lines(language: str, company: str, title: str, name: str | None) -> list[str]:
    values = {"company": company, "title": title, "name": name or NO_NAME[language]}
    return [line.format(**values) for line in FIXED[language]]


def greeting(language: str, company: str, title: str, name: str | None) -> str:
    """The first thing said: AI disclosure and name confirmation, nothing else."""
    return " ".join(fixed_lines(language, company, title, name)[:2])


def script_lines(opening) -> list[str]:
    """`opening` has language, company_name, title, call_context and questions (dicts)."""
    lines = fixed_lines(
        opening.language, opening.company_name, opening.title, SAMPLE_NAME[opening.language]
    )
    if opening.call_context.strip():
        lines.append(opening.call_context.strip())
    lines += [q["text"] for q in opening.questions]
    return lines
