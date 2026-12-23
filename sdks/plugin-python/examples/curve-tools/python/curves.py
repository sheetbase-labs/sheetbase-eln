from sheetbase_plugin import PluginError


def percent_of_max(data):
    """An analysis gets the dataset's rows as a DataFrame and answers with a table."""
    if "value" not in data.columns:
        raise PluginError("Choose the column that holds the values.")
    data = data.copy()
    if "group" not in data.columns:
        data["group"] = "all"
    largest = data.groupby("group")["value"].transform("max")
    data["percent"] = (data["value"] / largest * 100).round(1)
    return data[["group", "value", "percent"]]
