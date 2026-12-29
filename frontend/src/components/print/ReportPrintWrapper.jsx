import ReportPrintButton from "./ReportPrintButton";

const COMPANY = {
  name: "Haidery Interior",
  code: "",
};

/**
 * Renders on-screen report content plus a single company print preview.
 */
const ReportPrintWrapper = ({
  title,
  subtitle = "",
  metaLeft,
  metaRight,
  printContent = null,
  documentTitle = "",
  orientation = "portrait",
  children,
}) => {
  if (!children && !printContent) return null;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        <ReportPrintButton
          title={title}
          subtitle={subtitle}
          metaLeft={metaLeft}
          metaRight={metaRight}
          printContent={printContent}
          documentTitle={documentTitle}
          orientation={orientation}
          company={COMPANY}
          buttonLabel="Print Haidery Interior"
        >
          {children}
        </ReportPrintButton>
      </div>
      {children}
    </>
  );
};

export default ReportPrintWrapper;
