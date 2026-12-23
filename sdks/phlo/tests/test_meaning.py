from phlo_sheetbase import parse_column_doc


def test_label_only():
    m = parse_column_doc("Title")
    assert (m.label, m.unit, m.ucum, m.description) == ("Title", None, None, None)


def test_unit_with_ucum_and_description():
    m = parse_column_doc("IC50 | unit: nM (UCUM nmol/L) | The concentration that inhibits its target by half.")
    assert m.label == "IC50"
    assert m.unit == "nM"
    assert m.ucum == "nmol/L"
    assert m.description == "The concentration that inhibits its target by half."


def test_unit_without_code():
    m = parse_column_doc("VCD | unit: ×10⁶ cells/mL")
    assert (m.unit, m.ucum, m.description) == ("×10⁶ cells/mL", None, None)


def test_description_without_unit_keeps_pipes():
    m = parse_column_doc("Project | The project it belongs to. | Terms: a | b")
    assert m.unit is None
    assert m.description == "The project it belongs to. | Terms: a | b"


def test_empty():
    assert parse_column_doc(None).label is None
