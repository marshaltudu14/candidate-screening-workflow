"""What the simulated candidate says. English always: a real transcript is returned in English."""

ANSWERS = {
    "name": "Yes, speaking.", "time": "Yes, go ahead.", "yes": "Yes.", "no": "No.",
    "text": "Day shift works for me.",
}
ENDINGS = {
    "call_later": ("I am busy now. Please call later.", "Asked for a call later."),
    "wrong_number": ("No, you have the wrong number.", "Wrong number."),
    "not_interested": ("I am not interested in this job.", "Not interested in this opening."),
    "do_not_call": ("Please do not call me again.", "Asked not to be called again."),
    "wants_person": ("I would like to speak to a person.", "Wants to speak to a person."),
    "completed": ("Thank you.", "Answered the questions."),
}


def conversation(
    greeting: str, good_time: str, outcome: str, questions: list, answers: dict
) -> tuple[list[dict], str]:
    """(transcript, summary). Question texts stay as the recruiter typed them."""
    closing, summary = ENDINGS[outcome]
    turns = [("agent", greeting)]
    if outcome != "wrong_number":
        turns += [("user", ANSWERS["name"]), ("agent", good_time)]
        if outcome == "completed":
            turns.append(("user", ANSWERS["time"]))
            for question in questions:
                value = answers.get(question["id"])
                if value is None:
                    continue
                said = ANSWERS["yes" if value else "no"] if isinstance(value, bool) else str(value)
                turns += [("agent", question["text"]), ("user", said)]
    turns.append(("user", closing))
    return [{"role": role, "en_text": text} for role, text in turns], summary
