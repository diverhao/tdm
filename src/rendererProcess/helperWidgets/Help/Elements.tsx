import * as React from "react";
import { Link } from "react-router-dom";
import { HashLink } from "react-router-hash-link";
import { Log } from "../../../common/Log";

/**
 * Shared elements used by Help widget
*/

/**
 * @param link address of an external page
 * @param to path of an article in this help. The sidebar follows the article that is shown.
 */
export const LINK = ({ link, to, children }: { link?: string; to?: string; children?: React.ReactNode }) => {
    const elementRef = React.useRef<HTMLAnchorElement>(null)
    if (to === undefined) {
        return (
            <span>
                {" "}
                <a
                    style={{
                        color: "rgba(0,120,15,1)",
                        textDecoration: "none",
                    }}
                    ref={elementRef}
                    href={link}
                    target={"_blank"}
                    onMouseEnter={() => {
                        if (elementRef.current !== null) {
                            elementRef.current.style["textDecoration"] = "underline";
                        }
                    }}
                    onMouseLeave={() => {
                        if (elementRef.current !== null) {
                            elementRef.current.style["textDecoration"] = "none";
                        }
                    }}
                >
                    {children}
                </a>
                {" "}
            </span>
        )
    } else {
        return (
            <span>
                {" "}

                <Link
                    style={{
                        color: "rgba(0,120,15,1)",
                        textDecoration: "none",
                    }}
                    ref={elementRef}
                    to={to}
                    onMouseEnter={() => {
                        if (elementRef.current !== null) {
                            elementRef.current.style["textDecoration"] = "underline";
                        }
                    }}
                    onMouseLeave={() => {
                        if (elementRef.current !== null) {
                            elementRef.current.style["textDecoration"] = "none";
                        }
                    }}
                >
                    {children}
                </Link>
                {" "}
            </span>

        )
    }
}

export const H1 = ({ children, marginTop }: { children: React.ReactNode; marginTop?: string | number }) => {
    return (<p style={{
        fontSize: 35,
        marginBottom: 20,
        marginTop: marginTop === undefined ? "default" : marginTop,
        color: "rgba(0,0,0,1)",
        fontWeight: 500,
    }}>{children}</p>)
}

export const H2 = ({ children, marginTop, registry }: { children: string; marginTop?: string | number; registry?: React.MutableRefObject<Record<string, string[]>> }) => {
    // register 
    if (registry !== undefined) {
        registry.current[`${children}`] = [];
    }
    return (<p style={{
        fontSize: 25,
        marginBottom: 10,
        marginTop: marginTop === undefined ? "default" : marginTop,
        scrollMarginTop: 55, // top banner height + 5
        color: "rgba(0,0,0,1)",
        fontWeight: 500,
    }}
        id={children}>
        {children}
    </p>)
}

export const H3 = ({ children, marginTop, registry }: { children: string; marginTop?: string | number; registry?: React.MutableRefObject<Record<string, string[]>> }) => {
    // register 
    if (registry !== undefined) {
        const parentH2 = Object.keys(registry.current)[Object.keys(registry.current).length - 1];
        if (parentH2 !== undefined) {
            registry.current[parentH2].push(`${children}`);
        }
    }
    return (<p style={{
        fontSize: 20,
        marginBottom: 5,
        marginTop: marginTop === undefined ? "default" : marginTop,
        scrollMarginTop: 55, // top banner height + 5
        color: "rgba(0,0,0,1)",
        fontWeight: 500,
    }}
        id={children}
    >
        {children}
    </p>)
}

export const P = ({ children }: { children: React.ReactNode }) => {
    return <p
        style={{
            lineHeight: 1.6,
            whiteSpace: "normal",
            marginTop: 8,
            marginBottom: 8,
            color: "rgba(20,20,20,1)",
            fontWeight: 300,
        }}
    >
        {children}
    </p>
}

export const IMG = ({ children, src, width }: { children?: React.ReactNode; src: string; width?: string | number }) => {
    return (
        <div style={{
            display: "inline-flex",
            justifyContent: 'flex-start',
            alignItems: "center",
            width: "100%",
            marginTop: 20,
            marginBottom: 20,
        }}>
            <img width={width === undefined ? "70%" : width} src={src} style={{
                borderRadius: 5,
                overflow: "hidden",
                border: "solid 1px rgba(200,200,200,1)",
                boxSizing: "border-box",
            }}>{children}</img>
        </div>
    )
}

export const LI = ({ children }: { children: React.ReactNode }) => {
    return (
        <li style={{
            lineHeight: 1.6,
            color: "rgba(20,20,20,1)",
            fontWeight: 300,
        }}>{children}</li>
    )
}

export const CODE = ({ children }: { children: React.ReactNode }) => {
    const lines: string[] = [];
    if (typeof children === "string") {
        children.split("\n").forEach((line: string) => {
            if (line.trim() !== "") {
                lines.push(line);
            }
        });
    }

    const elementCopyRef = React.useRef<HTMLDivElement>(null);
    const [copyText, setCopyText] = React.useState("Copy");

    return (
        <div style={{
            fontFamily: "monospace",
            padding: 10,
            paddingTop: 5,
            paddingBottom: 5,
            border: "1px solid #ccc",
            borderRadius: 5,
            marginTop: 10,
            marginBottom: 10,
            width: "100%",
            display: "inline-flex",
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "flex-start",
            boxSizing: "border-box",
        }}>
            <div style={{
                display: "inline-flex",
                flexDirection: "column",
                width: "100%",
                margin: 0,
                padding: 0,
            }}>

                {lines.map((line: string, index: number) => {
                    return (
                        <pre style={{
                            marginTop: 3,
                            marginBottom: 3,
                            whiteSpace: "pre-wrap",
                        }} key={index}>
                            {line}
                        </pre>
                    )
                })}
            </div>

            <div
                ref={elementCopyRef}
                style={{
                    backgroundColor: "rgba(240,240,240,1)",
                    height: "100%",
                    display: "inline-flex",
                    flexShrink: 0,
                    justifyContent: "flex-start",
                    alignItems: "flex-end",
                    marginTop: 0,
                    marginBottom: 0,
                    padding: 3,
                    paddingLeft: 8,
                    paddingRight: 8,
                    borderRadius: 3,
                    fontFamily: "Inter, sans-serif",
                    cursor: "pointer",
                    fontSize: 12,
                }}
                onMouseEnter={() => {
                    if (elementCopyRef.current !== null) {
                        elementCopyRef.current.style["backgroundColor"] = "rgba(200,200,200,1)";
                    }
                }}
                onMouseLeave={() => {
                    if (elementCopyRef.current !== null) {
                        elementCopyRef.current.style["backgroundColor"] = "rgba(240,240,240,1)";
                    }
                }}
                onClick={async () => {
                    try {
                        // there is no clipboard in a page that is served over plain http
                        await navigator.clipboard.writeText(lines.join("\n"));
                    } catch (e) {
                        Log.error(e);
                        return;
                    }
                    setCopyText("Copied");
                    setTimeout(() => {
                        setCopyText("Copy");
                    }, 1000);
                }}
            >
                {copyText}
            </div>
        </div >
    )
}

export const SLIDESHOW = ({ images, titles, texts, width }: { images: string[]; titles: string[]; texts: React.ReactNode[]; width?: string | number }) => {
    const [imageIndex, setImageIndex] = React.useState(0);
    return (
        <div style={{
            width: width === undefined ? "70%" : width,
            aspectRatio: "2/1",
            position: "relative",
            display: "inline-flex",
            justifyContent: "center",
            alignItems: "center",
            flexDirection: "column",
            backgroundColor: "rgba(230, 230, 230, 1)",
            padding: 20,
            boxSizing: "border-box",
            borderRadius: 5,
            fontFamily: "Inter, sans-serif",
            fontSize: 16,
            fontWeight: 300,
            color: "rgba(20,20,20,1)",
        }}>
            <div style={{
                borderRadius: 3,
                overflow: "hidden",
            }}>
                <img width="100%" style={{
                    objectFit: "contain",
                }} src={images[imageIndex]}>
                </img>

            </div>
            <div style={{
                display: "inline-flex",
                justifyContent: "center",
                alignItems: "center",
                flexDirection: "column",
                width: "70%",
            }}>
                <div style={{
                    marginTop: 25,
                    marginBottom: 10,
                    textAlign: "center",
                    fontSize: 20,
                }}>
                    <b>{titles[imageIndex]}</b>
                </div>
                <div style={{
                    marginBottom: 25,
                    textAlign: "center",
                    lineHeight: 1.6,
                }}>
                    {texts[imageIndex]}
                </div>
                <div style={{
                    display: "inline-flex",
                    flexDirection: "row"
                }}>
                    {images.map((image: string, index: number) => {
                        return (
                            <div
                                key={image + `-${index}`}
                                style={{
                                    display: "inline-flex",
                                    cursor: "pointer",
                                }}
                                onClick={() => {
                                    setImageIndex(index)
                                }}
                            >
                                {index !== imageIndex ? <>&#9723;</> : <>&#9724;</>}
                            </div>)
                    })}
                </div>
            </div>
        </div>
    )
}

export const HASHLINK = ({ linkPath, text }: { linkPath: string; text: string }) => {
    const elementRef = React.useRef<HTMLAnchorElement>(null);
    return (
        <HashLink
            ref={elementRef}
            style={{
                color: "rgba(0,0,0,0.5)",
                textDecoration: "none",
            }}
            to={`${linkPath}#${text}`}
            onMouseEnter={
                () => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["color"] = `rgba(0,0,0,1)`;
                    }
                }
            }
            onMouseLeave={
                () => {
                    if (elementRef.current !== null) {
                        elementRef.current.style["color"] = `rgba(0,0,0,0.5)`;
                    }
                }
            }
        >{text}
        </HashLink>
    )
}

/** A file has an empty text, a folder has its contents. */
type type_tree = { [name: string]: type_tree | string };

/** Each level of the tree is one of these blocks at the start of a line. */
const treeIndentation = /(│   |├── |└── |    )/g;

const getTreeLevel = (line: string): number => {
    return line.match(treeIndentation)?.length ?? 0;
}

/**
 * Convert the output of the "tree" command to an object. An empty folder looks like a file.
 */
export const parseTree = (tree: string): type_tree => {
    // names that end with ~ are backup files of an editor
    const lines = tree.split('\n').filter(line => line.includes("── ") && !line.trim().endsWith("~"));

    const root: type_tree = {};
    // the folder that is open on each level
    const folders: type_tree[] = [root];
    lines.forEach((line, index) => {
        const level = getTreeLevel(line);
        const name = line.replace(treeIndentation, "").trim();
        const parent = folders[level - 1];
        if (index + 1 < lines.length && getTreeLevel(lines[index + 1]) > level) {
            const folder: type_tree = {};
            parent[name] = folder;
            folders[level] = folder;
        } else {
            parent[name] = "";
        }
    });
    return root;
}

export const TREEWRAP = ({ tree, sideNote }: { tree: type_tree; sideNote: Record<string, string> }) => {
    return (
        <div style={{
            border: "solid 1px rgba(200,200,200,1)",
            borderRadius: 5,
            width: "100%",
            paddingTop: 10,
            paddingBottom: 10,
            boxSizing: "border-box",
            marginTop: 20,
            marginBottom: 20,

        }}>
            <TREE tree={tree} sideNote={sideNote} prefix={""} />
        </div>
    )
}

const TREE = ({ tree, sideNote, prefix }: { tree: type_tree, sideNote: Record<string, string>, prefix: string }) => {
    return (
        <div
            style={{
                display: "inline-flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "flex-start",
                width: "100%",
                overflow: "hidden",
                transition: "maxHeight 1.2s ease",
                boxSizing: "border-box",
            }}
        >
            {Object.entries(tree).map(([key, value]) => {
                if (typeof value === 'object') {
                    // a folder
                    return (
                        <TREEFOLDER name={key} value={value} key={key} sideNote={sideNote} prefix={prefix}>
                        </TREEFOLDER>
                    );
                } else {
                    // a file or empty folder
                    return (
                        <div key={key} style={{ marginLeft: 30, padding: 0, display: "inline-flex", flexDirection: "column", justifyContent: "center", alignItems: "flex-start", backgroundColor: "rgba(240,240,240,0)", borderRadius: 3, boxSizing: "border-box", }}>
                            <TREENAME prefix={prefix} name={key} type={"file"} expanded={undefined} setExpanded={undefined} sideNote={sideNote} />
                        </div>
                    );
                }
            })}
        </div>
    )
}

const TREEFOLDER = ({ name, value, sideNote, prefix }: { name: string; value: type_tree; sideNote: Record<string, string>; prefix: string }) => {
    const [expanded, setExpanded] = React.useState(false);

    return (
        <div
            style={{
                marginLeft: 30,
                padding: 0,
                display: "inline-flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "flex-start",
                backgroundColor: "rgba(240,240,240,0)",
                borderRadius: 3,
                boxSizing: "border-box",
                transition: "background-color 1.2s ease",
            }}
        >
            <TREENAME prefix={prefix} name={name} type={"folder"} expanded={expanded} setExpanded={setExpanded} sideNote={sideNote} />
            <div
                style={{
                    opacity: 1,
                    overflow: "hidden",
                    width: "100%",
                }}
            >
                {expanded ?
                    <TREE prefix={prefix + "/" + name} tree={value} sideNote={sideNote} />
                    : null}
            </div>
        </div>
    )
}

const TREENAME = ({ name, type, expanded, setExpanded, sideNote, prefix }: { name: string; type: "file" | "folder"; expanded: boolean | undefined; setExpanded: React.Dispatch<React.SetStateAction<boolean>> | undefined; sideNote: Record<string, string>; prefix: string }) => {
    const [showSideNote, setShowSideNote] = React.useState(false);
    return (
        <span
            style={{
                cursor: type === "file" ? "default" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: 5,
                boxSizing: "border-box",
            }}
            onMouseDown={() => {
                if (type === "file" || setExpanded === undefined) {
                    // do nothing
                    return;
                }
                setExpanded(!expanded);
            }}
            onMouseEnter={() => {
                if (sideNote[prefix + "/" + name] !== undefined && sideNote[prefix + "/" + name] !== "") {
                    setShowSideNote(true);
                }
            }}
            onMouseLeave={() => {
                setShowSideNote(false);
            }}
        >
            <img src={type === "folder" ? "resources/webpages/folder-symbol.svg" : "resources/webpages/document-symbol.svg"} height={"16px"}></img>
            {" "}
            {name}
            {showSideNote && sideNote[prefix + "/" + name] !== undefined && sideNote[prefix + "/" + name] !== "" ?
                <TREESIDENOTE text={sideNote[prefix + "/" + name]}></TREESIDENOTE>
                :
                null}
        </span>
    )
}

const TREESIDENOTE = ({ text }: { text: string | undefined }) => {
    if (text === undefined || text === "") {
        return null;
    }

    return (
        <div style={{
            display: "inline-flex",
            boxSizing: "border-box",
            fontSize: 12,
            marginLeft: 30,
            color: "rgba(180,180,180,1)",
        }}>
            {text}
        </div>
    )
}

export const ARTICLE = ({ children, registry, title, linkPath }: { children: React.ReactNode; registry?: React.MutableRefObject<Record<string, string[]>>; title: string; linkPath: string }) => {
    const [, forceUpdate] = React.useState({});
    React.useEffect(() => {
        forceUpdate({});
    }, [])
    return (
        <div style={{
            display: "inline-flex",
            width: "100%",
            flexDirection: "column",
            justifyContent: "flex-start",
            alignItems: "flex-start",
            boxSizing: "border-box",
            paddingLeft: 20,
            marginBottom: 30,
            color: "rgba(50,50,50,1)",
            fontWeight: 300,
            fontFamily: "Inter, sans-serif",
            // a long web address or file name must not make the page wider than a small window
            overflowWrap: "anywhere",
        }}>
            {/* dummy spaces for articles that are not wide enough */}
            <div style={{
                userSelect: "none",
                height: 1,
                paddingLeft: 20,
                width: "100%",
                backgroundColor: "rgba(255,0,0,0)",
                color: "rgba(0,0,0,0)",
            }}>
            </div>

            <H1 marginTop={0}>{title}</H1>
            {registry !== undefined ?
                <ul style={{
                    paddingLeft: 0,
                    listStyleType: "none",
                    lineHeight: 1.5,
                }}>
                    {Object.keys(registry.current).map((titleH2: string) => {
                        return (
                            <li key={titleH2}>
                                <HASHLINK text={titleH2} linkPath={linkPath}></HASHLINK>
                                <ul style={{
                                    paddingLeft: 15,
                                    listStyleType: "none",
                                }}>
                                    {registry.current[titleH2].map((titleH3: string) => {
                                        return (
                                            <li key={titleH3}>
                                                <HASHLINK text={titleH3} linkPath={linkPath}></HASHLINK>
                                            </li>
                                        )
                                    })}
                                </ul>
                            </li>
                        )
                    })}
                </ul> : null}

            {children}

            <div style={{
                width: "100%",
                display: "inline-flex",
                justifyContent: "center",
                alignItems: "center",
                flexDirection: "column",
                color: "rgba(0,0,0,0.5)",
            }}>
                <div style={{
                    width: "100%",
                }}>
                    <hr />
                </div>
                Copyright &copy; 2024, the TDM contributors.
            </div>
        </div>
    )
}
