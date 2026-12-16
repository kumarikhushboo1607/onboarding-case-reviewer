import type { OnboardingCase } from "@ocr/shared";
import { words } from "../format";

function Fields({ title, values }: { title: string; values: Record<string, string> }) {
  return (
    <div>
      <h3>{title}</h3>
      <dl>
        {Object.entries(values).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function CaseDetails({ item }: { item: OnboardingCase }) {
  const { identity, address } = item.profile;
  const flagged = Object.entries(item.riskIndicators).filter(([, on]) => on);

  return (
    <section>
      <h2>
        {item.reference} <small>{item.id}</small>
      </h2>
      <div className="columns">
        <Fields
          title={item.customerType === "business" ? "Director" : "Identity"}
          values={{
            Name: identity.name,
            "Date of birth": identity.dateOfBirth,
            Nationality: identity.nationality,
            "ID document": identity.idDocumentNumber,
          }}
        />
        <Fields
          title="Address"
          values={{ Street: address.line1, City: address.city, Postcode: address.postcode, Country: address.country }}
        />
        {"company" in item.profile ? (
          <Fields
            title="Company"
            values={{
              Name: item.profile.company.name,
              Registration: item.profile.company.registrationNumber,
              Description: item.profile.company.description,
            }}
          />
        ) : (
          <Fields
            title="Employment"
            values={{
              Employer: item.profile.employment.employer,
              Occupation: item.profile.employment.occupation,
              Description: item.profile.employment.description,
            }}
          />
        )}
      </div>
      <h3>Documents</h3>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Type</th>
              <th>Number</th>
              <th>Issued</th>
              <th>Expires</th>
              <th>Name</th>
              <th>Date of birth</th>
              <th>Address</th>
              <th>Remarks</th>
            </tr>
          </thead>
          <tbody>
            {item.documents.map((doc, index) => (
              <tr key={index}>
                <td>{words(doc.type)}</td>
                <td>{doc.number}</td>
                <td>{doc.issueDate}</td>
                <td>{doc.expiryDate ?? "–"}</td>
                <td>{doc.nameOnDocument}</td>
                <td>{doc.dateOfBirthOnDocument ?? "–"}</td>
                <td>{doc.addressOnDocument ?? "–"}</td>
                <td>{doc.remarks ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        <strong>Risk indicators:</strong> {flagged.length ? flagged.map(([name]) => name).join(", ") : "none set"}
      </p>
      <p>
        <strong>Notes:</strong> {item.notes || "none"}
      </p>
    </section>
  );
}
